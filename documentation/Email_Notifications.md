# QueueLess — SMTP Email Notification System

## 1. Architecture (`server/services/emailService.js` & `emailTemplates.js`)
QueueLess uses a single shared **Nodemailer** service configured via environment variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME`). Credentials are never hardcoded or sent to the frontend.

All outgoing emails share `deliverEmailWithLog(...)`, providing:
- Email format validation (`isValidEmail`).
- Graceful handling when SMTP env vars are unconfigured (`SKIPPED_SMTP_UNCONFIGURED` logged cleanly without crashing queue or auth flows).
- Automatic retries for transient SMTP network errors (`ETIMEDOUT`, `ECONNRESET`, 4xx responses).
- Persistent delivery auditing in the MongoDB `EmailLog` collection (`PENDING`, `SENT`, `FAILED`, `SKIPPED_*`).
- Test transport injection (`setEmailTransportOverride`) for automated Jest & integration testing.

## 2. Supported Transactional Email Events

| Event / Type | Trigger Point | Template Builder |
| :--- | :--- | :--- |
| `WELCOME_EMAIL` | Successful user registration (`POST /api/auth/register`) | `buildWelcomeEmail` |
| `EMAIL_OTP` | OTP Login request (`POST /api/auth/otp/request`) | `buildOtpLoginEmail` |
| `TOKEN_BOOKED` | Online or walk-in token creation (`bookToken`) | `buildTokenBookedEmail` |
| `TOKEN_APPROACHING` | Queue advancement puts customer within 2 turns ahead | `buildTokenApproachingEmail` |
| `TOKEN_CALLED` | Staff clicks Call Next or Call Specific Token | `buildTokenCalledEmail` |
| `TOKEN_RECALLED` | Staff clicks Recall Patient/Customer | `buildTokenCalledEmail({ isRecall: true })` |
| `TOKEN_SERVING` | Staff starts serving token (enabled when `EMAIL_ON_SERVING=true`) | `buildTokenServingEmail` |
| `TOKEN_SKIPPED` | Staff skips an absent customer/patient | `buildTokenSkippedEmail` |
| `TOKEN_COMPLETED` | Staff marks token service completed | `buildTokenCompletedEmail` |
| `TOKEN_CANCELLED` | Customer or staff cancels token | `buildTokenCancelledEmail` |

Every HTML template includes responsive light-theme markup plus an automatically generated plain-text fallback (`buildPlainText`). Office Admins and Super Admins can monitor live SMTP status (`GET /api/office/email-status`) and per-office delivery logs (`GET /api/office/email-logs`) inside `/office/settings`.
