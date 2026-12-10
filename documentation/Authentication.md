# QueueLess — Authentication, Security & Email OTP

## 1. Password Registration & Login
- **Separate Routes:** Dedicated standalone Customer routes at `/login` ([LoginPage.jsx](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/src/components/LoginPage.jsx)) and `/signup` ([SignupPage.jsx](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/src/components/SignupPage.jsx)), plus `/office/login` for Office/Hospital staff and admins.
- **Registration (`POST /api/auth/register`):** Validates required fields, prevents duplicate emails (`409`), hashes passwords via `bcryptjs` (`saltRounds: 10`), stores user with `CUSTOMER` default tier, triggers Welcome Email (`WELCOME_EMAIL`), and returns signed JWT.
- **Login (`POST /api/auth/login`, `/api/auth/office-login`):** Validates credentials (`401` on invalid), blocks `INACTIVE`/`SUSPENDED` accounts (`403`), and issues JWT (`JWT_EXPIRES_IN || JWT_EXPIRE || '7d'`).

## 2. Passwordless Email OTP Login
- **`POST /api/auth/otp/request`:** Generates cryptographically random 6-digit code (`crypto.randomInt`), stores only SHA-256 `otpHash` in `Otp` with 10-minute TTL expiry, enforces 30-second cooldown and max 5 requests per 15-minute window (`429`), and emails the OTP via Nodemailer (`EMAIL_OTP`).
- **`POST /api/auth/otp/verify`:** Enforces max 5 attempts (`429` lockout), checks expiry (`400`), compares hashes with `crypto.timingSafeEqual`, atomically claims `usedAt` to block replay/reuse, logs `EMAIL_OTP_LOGIN` in `AuditLog`, and issues JWT.

## 3. Security Controls
- Security HTTP headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, disabled `X-Powered-By`).
- Sliding-window route rate limiters (`server/middleware/rateLimiter.js`) on auth and OTP endpoints.
- Socket.IO JWT handshake validation in `server/services/socketService.js` restricting `subscribe_user` (exact user match), `join_super_admin` (`SUPER_ADMIN` only), and `join_office` (assigned office staff/admin or `SUPER_ADMIN`).
- `GET /api/auth/demo-accounts` disabled with `404` when `NODE_ENV=production`.
