# Telangana Go — Backend Setup Guide

## Folder Structure
```
telangana-go-backend/
├── server.js             ← Main backend server
├── package.json          ← Dependencies
├── .env                  ← Your secrets (create this)
├── .env.example          ← Template for .env
├── serviceAccountKey.json← Firebase service account (download from Firebase)
└── frontend.html         ← Updated frontend (open in browser)
```

---

## Step 1 — Install Node.js
Download from https://nodejs.org (version 18 or higher)

---

## Step 2 — Get your Firebase Service Account Key
1. Go to https://console.firebase.google.com
2. Open your project → Project Settings (gear icon)
3. Click the **Service Accounts** tab
4. Click **"Generate new private key"** → Download the JSON file
5. Rename it to `serviceAccountKey.json`
6. Place it in the same folder as `server.js`

---

## Step 3 — Get your Fast2SMS API Key
1. Sign up at https://fast2sms.com
2. Add ₹50 minimum credit (required to send SMS)
3. Go to Dashboard → **Dev API**
4. Copy your API key

---

## Step 4 — Create your .env file
Copy `.env.example` to `.env` and fill in:

```
FAST2SMS_API_KEY=paste_your_fast2sms_key_here
APP_ID=telangana-rtc-live-backend
FRONTEND_ORIGIN=*
PORT=3000
```

---

## Step 5 — Install dependencies & run
Open a terminal in the project folder:

```bash
# Install packages
npm install

# Start the server
npm start

# Or for development with auto-restart:
npm run dev
```

You should see:
```
🚌 Telangana Go Backend running on http://localhost:3000
   Health: http://localhost:3000/api/health
```

---

## Step 6 — Open the frontend
Open `frontend.html` in your browser.
The frontend is already configured to talk to `http://localhost:3000`.

---

## Step 7 — Test it
1. Enter your real mobile number
2. Click "Send OTP to My Number"
3. You'll receive a real SMS within seconds
4. Enter the OTP and log in

---

## Deploying to Production (Render.com — Free)

1. Push your backend folder to a GitHub repo
   (make sure `.env` and `serviceAccountKey.json` are in `.gitignore`!)
2. Go to https://render.com → New → Web Service
3. Connect your GitHub repo
4. Set Build Command: `npm install`
5. Set Start Command: `node server.js`
6. Add Environment Variables in Render dashboard:
   - `FAST2SMS_API_KEY` = your key
   - `APP_ID` = telangana-rtc-live-backend
   - `FRONTEND_ORIGIN` = your frontend URL
7. Add your `serviceAccountKey.json` contents as an env var or use Render's secret files
8. In `frontend.html`, change:
   ```js
   const BACKEND_URL = 'https://your-app.onrender.com';
   ```

---

## API Reference

### POST /api/send-otp
```json
Request:  { "mobile": "9876543210" }
Success:  { "ok": true, "message": "OTP sent to +919876543210" }
Error:    { "ok": false, "error": "Please wait 45 seconds..." }
```

### POST /api/verify-otp
```json
Request:  { "mobile": "9876543210", "otp": "4832" }
Success:  { "ok": true, "message": "Mobile number verified successfully." }
Error:    { "ok": false, "error": "Incorrect OTP. 4 attempts remaining." }
```

### GET /api/health
```json
{ "ok": true, "service": "Telangana Go OTP Backend", "timestamp": "..." }
```

---

## Security Features Built In
- OTP expires after 5 minutes
- Max 5 wrong attempts before OTP is invalidated
- Rate limit: 1 OTP request per 60 seconds per number
- API key never exposed to the browser
- OTP never returned in API responses
