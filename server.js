// ============================================================
//  Telangana Go — OTP Backend Server
//  Stack: Node.js + Express + Firebase Admin + Fast2SMS
//  Run:   node server.js
// ============================================================

const express    = require('express');
const cors       = require('cors');
const admin      = require('firebase-admin');
const fetch      = (...args) => import('node-fetch').then(({default: f}) => f(...args));
require('dotenv').config();

// 👇 ADD THIS LINE HERE
console.log("API KEY FROM ENV:", process.env.FAST2SMS_API_KEY);

// ── Firebase Admin Init ──────────────────────────────────────
// Download your serviceAccountKey.json from:
// Firebase Console → Project Settings → Service Accounts → Generate new private key
const serviceAccount = require('./serviceAccountKey.json');

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const db    = admin.firestore();
const APP_ID = process.env.APP_ID || 'telangana-rtc-live-backend';

// ── Express Setup ────────────────────────────────────────────
const app  = express();
app.use(express.json());

// Allow requests from your frontend origin
// In production, replace '*' with your actual frontend URL
// e.g. 'https://your-frontend.vercel.app'
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || '*',
  methods: ['GET', 'POST'],
}));

// ── Helper: Generate 4-digit OTP ────────────────────────────
function generateOTP() {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

// ── Helper: Validate Indian mobile number ───────────────────
function isValidMobile(mobile) {
  return /^[6-9]\d{9}$/.test(mobile);
}

// ── Helper: Send SMS via Fast2SMS ───────────────────────────
// 🔥 ADD HERE (above route)
async function sendSMSviaFast2SMS(mobile, otp) {
  const url = "https://www.fast2sms.com/dev/bulkV2";

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: process.env.FAST2SMS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        route: "q",
        message: `Your OTP is ${otp}`,
        language: "english",
        numbers: mobile,
      }),
    });

    const text = await response.text();
    console.log("RAW Fast2SMS:", text);

    if (!text) {
      return { return: false, message: "Empty response from Fast2SMS" };
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { return: false, message: "Invalid JSON from Fast2SMS" };
    }

    return data;

  } catch (error) {
    console.error("Fast2SMS Error:", error);
    return { return: false, message: "SMS sending failed" };
  }
}


// ═══════════════════════════════════════════════════════════
//  ROUTE 1: POST /api/send-otp
//  Body: { mobile: "9876543210" }
//  - Generates OTP
//  - Saves to Firestore with 5-min expiry
//  - Sends real SMS via Fast2SMS
// ═══════════════════════════════════════════════════════════
app.post('/api/send-otp', async (req, res) => {
  try {
    const { mobile } = req.body;

    // ── Validation ──────────────────────────────────────────
    if (!mobile || !isValidMobile(mobile)) {
      return res.status(400).json({
        ok: false,
        error: 'Please provide a valid 10-digit Indian mobile number.',
      });
    }

    // ── Rate limiting: max 1 OTP per minute per number ──────
    const otpRef  = db.collection('artifacts').doc(APP_ID)
                      .collection('public').doc('data')
                      .collection('otps').doc(mobile);
    const existing = await otpRef.get();

    if (existing.exists) {
      const data = existing.data();
      const secondsSinceLast = (Date.now() - data.createdAt) / 1000;
      if (secondsSinceLast < 60) {
        return res.status(429).json({
          ok: false,
          error: `Please wait ${Math.ceil(60 - secondsSinceLast)} seconds before requesting a new OTP.`,
        });
      }
    }

    // ── Generate & Store OTP ─────────────────────────────────
    const otp = generateOTP();
    await otpRef.set({
      code:      otp,
      createdAt: Date.now(),
      expires:   Date.now() + 5 * 60 * 1000, // 5 minutes
      status:    'pending',
      attempts:  0,
    });

    // ── Send via Fast2SMS ─────────────────────────────────────
    const smsResult = await sendSMSviaFast2SMS(mobile, otp);
console.log("Fast2SMS Response:", smsResult);
    if (!smsResult.return) {
      // SMS failed — clean up Firestore entry
      await otpRef.delete();
      console.error('[Fast2SMS Error]', smsResult);
      return res.status(502).json({
        ok: false,
        error: 'SMS delivery failed. Please try again.',
      });
    }

    console.log(`[OTP Sent] +91${mobile} → request_id: ${smsResult.request_id}`);

    return res.json({
      ok: true,
      message: `OTP sent to +91${mobile}`,
      // Never send the actual OTP in the response!
    });

  } catch (err) {
    console.error('[/api/send-otp Error]', err);
    return res.status(500).json({ ok: false, error: 'Internal server error.' });
  }
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 2: POST /api/verify-otp
//  Body: { mobile: "9876543210", otp: "4321" }
//  - Reads OTP from Firestore
//  - Checks code + expiry + attempt count
//  - Marks as verified on success
// ═══════════════════════════════════════════════════════════
app.post('/api/verify-otp', async (req, res) => {
  try {
    const { mobile, otp } = req.body;

    // ── Validation ──────────────────────────────────────────
    if (!mobile || !isValidMobile(mobile)) {
      return res.status(400).json({ ok: false, error: 'Invalid mobile number.' });
    }
    if (!otp || otp.length !== 4) {
      return res.status(400).json({ ok: false, error: 'OTP must be 4 digits.' });
    }

    // ── Fetch OTP record ────────────────────────────────────
    const otpRef = db.collection('artifacts').doc(APP_ID)
                     .collection('public').doc('data')
                     .collection('otps').doc(mobile);
    const snap = await otpRef.get();

    if (!snap.exists) {
      return res.status(404).json({ ok: false, error: 'No OTP session found for this number.' });
    }

    const data = snap.data();

    // ── Check if already verified ───────────────────────────
    if (data.status === 'verified') {
      return res.status(400).json({ ok: false, error: 'This OTP has already been used.' });
    }

    // ── Check attempt limit (max 5) ─────────────────────────
    if (data.attempts >= 5) {
      await otpRef.delete();
      return res.status(429).json({ ok: false, error: 'Too many attempts. Please request a new OTP.' });
    }

    // ── Check expiry ────────────────────────────────────────
    if (Date.now() > data.expires) {
      await otpRef.delete();
      return res.status(410).json({ ok: false, error: 'OTP has expired. Please request a new one.' });
    }

    // ── Check code ──────────────────────────────────────────
    if (data.code !== otp) {
      // Increment attempt counter
      await otpRef.update({ attempts: data.attempts + 1 });
      const remaining = 5 - (data.attempts + 1);
      return res.status(401).json({
        ok: false,
        error: `Incorrect OTP. ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining.`,
      });
    }

    // ── SUCCESS — mark as verified ───────────────────────────
    await otpRef.update({ status: 'verified', verifiedAt: Date.now() });

    console.log(`[OTP Verified] +91${mobile}`);

    return res.json({
      ok: true,
      message: 'Mobile number verified successfully.',
    });

  } catch (err) {
    console.error('[/api/verify-otp Error]', err);
    return res.status(500).json({ ok: false, error: 'Internal server error.' });
  }
});

// ── Health check ─────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'Telangana Go OTP Backend', timestamp: new Date().toISOString() });
});

// ── Start Server ─────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚌 Telangana Go Backend running on http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/api/health\n`);
});
