# QueueLess — REST API Documentation

Base URL: `/api` (Health check: `GET /api/health`)

## 1. Authentication & Email OTP (`/api/auth`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Registers user in MongoDB, hashes password, rejects duplicate email (`409`), sends welcome email, returns JWT. |
| `POST` | `/api/auth/login` | Public | Validates email & password (`401` on invalid, `403` if `INACTIVE`/`SUSPENDED`), returns JWT. |
| `POST` | `/api/auth/office-login` | Public (Staff/Admin) | Verifies office role (`STAFF`/`ADMIN`/`SUPER_ADMIN`), logs `OFFICE_LOGIN` audit entry, returns JWT. |
| `POST` | `/api/auth/otp/request` | Public | Requests 6-digit login OTP for registered active user; enforces 30s cooldown & rate limit (`429`); delivers via SMTP. |
| `POST` | `/api/auth/otp/verify` | Public | Verifies hashed OTP with attempt cap (`429`) & single-use atomic lock (`usedAt`), issues JWT. |
| `GET` | `/api/auth/me` | Bearer JWT | Returns current authenticated user profile. |
| `PATCH` | `/api/auth/profile` | Bearer JWT | Updates user name/phone. |
| `POST` | `/api/auth/change-password` | Bearer JWT | Changes password after verifying current password. |
| `POST` | `/api/auth/forgot-password` | Public | Generates SHA-256 password reset token. |
| `POST` | `/api/auth/reset-password` | Public | Resets password using valid unexpired reset token. |
| `POST` | `/api/auth/logout` | Public | Stateless logout confirmation. |
| `GET` | `/api/auth/demo-accounts` | Dev Only | Returns demo credentials in non-production; returns `404` when `NODE_ENV=production`. |

## 2. Customer Portal & Queue Endpoints
- `GET /api/businesses`, `GET /api/businesses/:id` — Venue/hospital directory and service wait summaries.
- `GET /api/queues`, `GET /api/queues/:queueId/status` — Live queue state.
- `POST /api/queues/:queueId/join` — Book virtual queue token (`tokenNumber`, `qrTokenHash`, `predictionMeta`, confirmation email).
- `GET /api/tokens/my` — Active and past tokens for logged-in user.
- `GET /api/tokens/:tokenId/public` — Public digital pass lookup for QR code scanning.
- `PATCH /api/tokens/:tokenId/cancel`, `PATCH /api/tokens/:tokenId/pushback`, `POST /api/tokens/:tokenId/feedback`.
- `POST /api/qr/verify` — Verifies scanned QR token signature.
- `GET /api/analytics/overview?businessId=...` — Venue traffic metrics.
- `GET /api/analytics/platform` — Platform-wide counters and server health.
- `GET /api/analytics/prediction-model?businessId=...` — Ridge Regression + EWMA wait-time model diagnostics and MAE/RMSE validation.
- `GET /api/analytics/intelligence?businessId=...` — Unified AI Queue Intelligence bundle (predictions, optimization recommendations, peak forecast, statistical anomalies).
- `GET /api/notifications/my`, `DELETE /api/notifications/clear`.

## 3. Office Management Panel & Admin Users (`/api/office`)
All `/api/office/*` routes require `verifyToken` and at least `OFFICE_STAFF` / `HOSPITAL_STAFF` (`ANY_OFFICE_ROLE`), with administrative routes guarded by `ADMIN_ROLES` (`OFFICE_ADMIN`, `HOSPITAL_ADMIN`, `SUPER_ADMIN`) or `SUPER_ONLY`.

- **Dashboard, Analytics & AI:** `GET /api/office/me`, `GET /api/office/dashboard`, `GET /api/office/analytics`, `GET /api/office/ai-intelligence`, `GET /api/office/history`, `GET /api/office/audit-logs`, `GET /api/office/feedback`, `GET /api/office/email-logs`, `GET /api/office/email-status` (Admin+).
- **Live Queue Operations:** `GET /api/office/queue`, `POST /api/office/queue/call-next`, `POST /api/office/tokens/walk-in`, `POST /api/office/tokens/:tokenId/call`, `POST /api/office/tokens/:tokenId/recall`, `POST /api/office/tokens/:tokenId/serve`, `POST /api/office/tokens/:tokenId/complete`, `POST /api/office/tokens/:tokenId/skip`, `POST /api/office/tokens/:tokenId/cancel`, `POST /api/office/tokens/:tokenId/requeue`, `PATCH /api/office/tokens/:tokenId/priority`.
- **Services, Staff, Counters, Offices:** CRUD routes under `/api/office/services`, `/api/office/staff`, `/api/office/counters`, `/api/office/offices`, and `/api/office/super-stats`.
- **Admin Manage Users (Strict Admin & Super Admin Only):**
  - `GET /api/office/users` — Filterable by `search`, `role`, `status`, `officeId`; returns token counts and omits `passwordHash`.
  - `POST /api/office/users` — Creates new user with hashed password & audit log.
  - `PATCH /api/office/users/:userId` — Updates details, role, status, or password.
  - `PATCH /api/office/users/:userId/status` — Toggles `ACTIVE` / `INACTIVE` / `SUSPENDED` (prevents self-deactivation).
  - `DELETE /api/office/users/:userId` — Deletes user & clears OTPs (prevents self-deletion).
  - `GET /api/office/users/:userId/tokens` — Returns user's full MongoDB token booking history.
