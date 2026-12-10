# QueueLess AI-Powered Customer Voice Calling System

This document describes the architecture, database extensions, API contracts, consent & compliance model, Twilio/SMS provider setup, webhook signature validation, local HTTPS testing, and testing coverage for the QueueLess AI Voice Calling integration.

---

## 1. Architecture Overview

The AI Customer Voice Calling system extends the existing QueueLess backend (`Node.js + Express + MongoDB + Socket.IO`) and React 19 Vite UI (`/office` portal and Customer Profile) without duplicating authentication, queue logic, or databases.

### Core Modules
- **Models (`server/models/`):**
  - `User.js` — stores verified E.164 `phoneNumber`, `phoneCountryCode` (`+91` default), `phoneVerified`, `phoneVerifiedAt`, `voiceReminderConsent`, `voiceReminderConsentAt`, `voiceReminderOptOutAt`.
  - `Business.js` — stores per-office `voiceCallSettings` (auto-call toggles, `callingHoursStart`/`callingHoursEnd`, `maxRetryAttempts`, `minRetryIntervalMinutes`, retry policy flags).
  - `Token.js` — tracks `arrivalConfirmation` (`PENDING`, `CONFIRMED`, `RUNNING_LATE`, `UNABLE_TO_ATTEND`, `NOT_CONFIRMED`), `arrivalConfirmedAt`, `expectedDelayMinutes`, `lastVoiceCall`, `lastCallStatus`, `lastCallAt`.
  - `Otp.js` — supports `'LOGIN'` and `'PHONE_VERIFY'` OTPs hashed in MongoDB with expiry, attempt limits, and cooldown checks.
  - `VoiceCall.js` — persists every outbound call attempt (`callId`, `providerCallId`, `officeId`, `tokenId`, `customerId`, `dialedPhoneMasked`, `callStatus`, `detectedIntent`, `arrivalConfirmation`, `conversationTranscript`, `consentSnapshot`, `webhookEventIds`, `transcriptExpiresAt`), enforcing a partial unique index preventing duplicate simultaneous active calls per `tokenId`.
- **Services (`server/services/`):**
  - `phoneVerificationService.js` — validates/normalizes Indian `+91` 10-digit mobiles (`[6-9]\d{9}`) and E.164 numbers, dispatches real SMS OTPs (Twilio Messaging / Fast2SMS), verifies hashed OTPs, revokes verification when phone changes, and manages opt-in/opt-out consent.
  - `telephonyService.js` — wraps the official `twilio` Node SDK (`twilio.calls.create`, `twilio.validateRequest` for `X-Twilio-Signature`, TwiML `<Gather>` / `<Hangup>` response builders).
  - `voiceAgentService.js` — fetches fresh MongoDB queue/wait-time predictions via `calculateWaitTimePrediction`, builds safe recipient-verification & booking scripts, scrubs sensitive strings from transcripts, and classifies 8 customer intents (with optional OpenAI/Gemini NLU or deterministic DTMF/regex matching).
  - `voiceCallService.js` — enforces strict call eligibility & consent checks, office isolation, active-call locking, idempotent Twilio webhook event handling, safe cancellation confirmation (`9` / explicit speech confirmation), Socket.IO broadcasting, and Notification records.
  - `voiceCallScheduler.js` — optional interval scheduler (`ENABLE_VOICE_CALL_SCHEDULER=true`) obeying per-office calling hours, retry intervals, and consent.

---

## 2. API Endpoints

### Customer Phone Verification & Voice Consent (`/api/customer`)
- `POST /api/customer/phone/send-otp` — validates & normalizes mobile, checks resend cooldown, delivers OTP via configured SMS provider (`503 SMS_UNCONFIGURED` if missing).
- `POST /api/customer/phone/verify-otp` — verifies hashed OTP with attempt limits, sets `phoneVerified = true` and `phoneVerifiedAt`.
- `PATCH /api/customer/phone` — updates customer phone number and revokes verification until re-verified.
- `PATCH /api/customer/voice-consent` — enables or withdraws `voiceReminderConsent` (enabling requires `phoneVerified === true`).

### Office AI Customer Calls (`/api/office/voice-calls`, scoped to office)
- `GET /api/office/voice-calls` — returns bookings filtered by `today`, `upcoming`, `completed`, `pending_calls`, `unanswered`, `confirmed_arrival`, `running_late`, plus call logs, office KPIs, settings, and live `providerStatus`.
- `GET /api/office/voice-calls/statistics` — returns call KPIs for the assigned office.
- `PATCH /api/office/voice-calls/settings` — updates `voiceCallSettings` (`OFFICE_ADMIN`, `HOSPITAL_ADMIN`, `SUPER_ADMIN`).
- `GET /api/office/voice-calls/:id` — returns call details and sanitized fields (`403` across offices).
- `GET /api/office/voice-calls/:id/transcript` — returns sanitized conversation transcript (`403` across offices).
- `POST /api/office/voice-calls/:tokenId/initiate` — initiates a real Twilio call to `token.user.phoneNumber` (ignores any phone passed in body; rejects unverified/opted-out/non-active/cross-office requests).
- `POST /api/office/voice-calls/:id/retry` — retries `NO_ANSWER`, `BUSY`, or `FAILED` calls within `maxRetryAttempts` and `minRetryIntervalMinutes`.
- `POST /api/office/voice-calls/:tokenId/sms` — sends a real booking reminder SMS to an OTP-verified customer.

### Signed Twilio Webhooks (`/api/voice/webhook`)
- `POST /api/voice/webhook/status` — validates `X-Twilio-Signature` (`403` if missing/invalid), idempotently updates call status (`RINGING`, `ANSWERED`, `COMPLETED`, `NO_ANSWER`, `BUSY`, `FAILED`) and duration.
- `POST /api/voice/webhook/response` — validates `X-Twilio-Signature` (`403` if missing/invalid), handles stage `greeting` (identity confirmation), `confirm_cancel`, and `menu` (arrival confirmation, late delay capture, unable-to-attend notice, repeat details, reschedule guidance, explicit cancel confirmation).

---

## 3. Twilio & SMS Setup Guide

1. **Create a Twilio Account & Buy/Verify Caller ID**
   - Enable **Voice Geo Permissions** for **India (`+91`)** (and any other target country codes) in Twilio Console → Voice → Settings → Geo Permissions.
   - Note that Twilio Trial accounts can only dial Verified Caller IDs until upgraded.
2. **Configure `server/.env`**
   ```env
   TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_PHONE_NUMBER=+1XXXXXXXXXX
   TWILIO_WEBHOOK_BASE_URL=https://your-public-domain.example.com

   # Choose twilio or fast2sms for SMS OTP & booking reminders
   SMS_PROVIDER=twilio
   SMS_API_KEY= # Required when SMS_PROVIDER=fast2sms
   SMS_SENDER_ID=QULESS

   # Optional external AI NLU (built-in DTMF + regex classifier runs when unset)
   VOICE_AI_PROVIDER=
   VOICE_AI_API_KEY=
   VOICE_AI_MODEL=
   ```
3. **Local Webhook Testing (`ngrok`)**
   - Run `ngrok http 5000`
   - Set `TWILIO_WEBHOOK_BASE_URL` to the HTTPS ngrok URL (e.g., `https://abcd-1234.ngrok-free.app`).
   - Twilio automatically receives `${TWILIO_WEBHOOK_BASE_URL}/api/voice/webhook/response` and `${TWILIO_WEBHOOK_BASE_URL}/api/voice/webhook/status` in the outbound call creation request.

---

## 4. Security, Privacy & Known Limitations
- **Recipient Privacy:** Before reading booking details on a call, the AI asks the listener to confirm they are the registered customer; on wrong-person confirmation, the call hangs up politely without reading queue/office specifics.
- **No Unconfigured Fake Delivery:** Without valid SMS/Twilio configuration on the server, OTP delivery and outbound calling honestly return HTTP `503` setup errors rather than simulating success.
- **Live PSTN Calling Requirement:** Real phone ringing and speech audio recognition require active paid/trial Twilio credentials and a public HTTPS webhook endpoint reachable by Twilio servers.
