# QueueLess — Authentication & Email OTP Specification

## 1. Password Authentication & JWT
- **Password Hashing:** `User.hashPassword` in `server/models/User.js` uses `bcryptjs` with a salt cost factor of `10`. `passwordHash` is configured with `select: false` and explicitly deleted in `User.prototype.toJSON()`.
- **JWT Signing:** `generateToken` in `server/controllers/authController.js` signs `{ id, email, role, normalizedRole }` using `process.env.JWT_SECRET` and expiration `process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRE || '7d'`.
- **Protected Routes & Status Checks:** `verifyToken` in `server/middleware/auth.js` verifies the Bearer JWT, loads the user from MongoDB, and rejects missing/expired tokens (`401`) or `INACTIVE`/`SUSPENDED` accounts (`403`).
- **Role-Based Access Control:** `requireRole(...allowedRoles)` checks canonical role tiers (`CUSTOMER`, `STAFF`, `ADMIN`, `SUPER_ADMIN`).

## 2. Welcome Email on Registration
Upon successful `POST /api/auth/register`:
1. Account is persisted in MongoDB.
2. `sendWelcomeEmail` (`server/services/emailService.js`) renders the responsive HTML + plain-text welcome template (`buildWelcomeEmail` in `server/services/emailTemplates.js`) containing the user's name, QueueLess branding, token booking overview, and portal link.
3. Delivery is recorded in `EmailLog` under `notificationType: 'WELCOME_EMAIL'` with deduplication key `welcome:<userId>`. Registration succeeds cleanly even if SMTP delivery encounters an external network error.

## 3. Passwordless Email OTP Login
Implemented in `server/models/Otp.js`, `server/controllers/authController.js`, and `src/components/AuthPage.jsx` / `AuthModal.jsx`:

- **Step 1 (`POST /api/auth/otp/request`):**
  1. Validates registered, active user account.
  2. Enforces **30-second resend cooldown** (`OTP_RESEND_COOLDOWN_SECONDS = 30`) and **rate limiting** (max 5 requests per 15-minute window, returning HTTP `429` with `retryAfterSeconds`).
  3. Invalidates any previous unused OTPs for `(email, 'LOGIN')`.
  4. Generates a cryptographically random 6-digit code (`crypto.randomInt(100000, 1000000)`) and stores only its **SHA-256 hash** (`Otp.hashCode(otp)`) with a **10-minute expiration** (`expiresAt` TTL index).
  5. Sends the OTP using the shared Nodemailer SMTP service (`sendOtpLoginEmail`).
- **Step 2 (`POST /api/auth/otp/verify`):**
  1. Rejects missing/already-used (`400`) or expired (`400`) OTP records.
  2. Tracks incorrect attempts (`$inc: { attempts: 1 }`) up to `maxAttempts = 5`, returning `429` on lockout and invalidating the OTP.
  3. Uses constant-time comparison (`crypto.timingSafeEqual`) on SHA-256 digests.
  4. Prevents replay/concurrent reuse by atomically claiming `{ _id, usedAt: null } -> { $set: { usedAt: now } }`.
  5. Updates `lastLoginAt`, writes an `EMAIL_OTP_LOGIN` `AuditLog` entry, and returns the user profile + signed JWT.
