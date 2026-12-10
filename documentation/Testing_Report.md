# QueueLess — Automated Testing & Verification Report

## 1. Isolated Test Environment (`npm test`)
- Jest + Supertest runs in ESM mode (`node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand`) via [jest.config.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/jest.config.js) and [jest.setup.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/tests/jest/jest.setup.js).
- Database isolation: `jest.setup.js` binds MongoDB to a dedicated test database (`mongodb://127.0.0.1:27017/queueless_jest_test` unless overridden via `TEST_MONGO_URI`), ensuring development/production collections are untouched. [testFixture.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/tests/jest/testFixture.js) seeds isolated office/service/queue/counter fixtures cleanly.
- Email testing injects a deterministic in-memory Nodemailer transport override (`setEmailTransportOverride`).

## 2. Jest + Supertest Suites (`server/tests/jest/`)
1. [auth.test.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/tests/jest/auth.test.js) (7 tests):
   - User registration + bcrypt hashing + Welcome Email (`EmailLog` verified).
   - Duplicate email rejection (`409`).
   - Valid login + security HTTP headers (`X-Content-Type-Options`, `X-Frame-Options`) + Profile update (`PATCH /api/auth/profile`) + Change password (`POST /api/auth/change-password`) + JWT `/api/auth/me` guard (`401`).
   - Invalid password rejection (`401`).
   - Email OTP request/verify flow + hashed `Otp` storage + 30s cooldown (`429`) + replay protection (`400`).
   - Max OTP verification lockout (`429`) + expired OTP rejection (`400`).
   - Production disabling of `/api/auth/demo-accounts` (`404` when `NODE_ENV=production`).
2. [adminUsers.test.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/tests/jest/adminUsers.test.js) (2 tests):
   - Unauthenticated (`401`), customer (`403`), and staff (`403`) blocking on `/api/office/users`.
   - Full Admin User CRUD lifecycle, status deactivation (`403` on login), token history, and delete.
3. [queueAndAi.test.js](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/server/tests/jest/queueAndAi.test.js) (2 tests):
   - Customer token booking + email confirmation fields (phone, queue position, pass) + Hospital queue sync + Call/Serve/Complete transitions + `EmailLog` assertions (`TOKEN_BOOKED`, `TOKEN_CALLED`, `TOKEN_COMPLETED`).
   - Cold-start insufficient-data fallback (`maeMins: null`), Ridge Regression chronological 75/25 holdout MAE/RMSE validation, optimization recommendations, peak-hour forecast, Z-score anomaly detection, and `GET /api/office/ai-intelligence`.

## 3. Standalone End-to-End Suites (`server/tests/`)
- `verify_system.js`, `test_office_panel.js`, `test_email_notifications.js`, `test_two_way_hospital_flow.js`, `test_live_flow.js`.
