# QueueLess — Customer Portal Workflow

1. **Account Onboarding:** Customer navigates to `/signup`, submits name, email, phone, and password (`POST /api/auth/register`), receives an automatic Welcome Email, and signs in.
2. **Password & Email OTP Sign-In:** At `/login`, customers authenticate via Password Login or passwordless Email OTP (`POST /api/auth/otp/request` -> `POST /api/auth/otp/verify`).
3. **Explore & Select Service:** Customer browses live hospitals/offices (`/`), opens Venue Details (`VenueModal.jsx`) showing real hourly traffic from MongoDB, and chooses a department/service.
4. **Book Virtual Token:** In `BookingModal.jsx`, customer submits details (`POST /api/queues/:queueId/join`). Backend atomically increments queue sequence, generates unique `tokenNumber` & `qrTokenHash`, computes AI wait prediction + interval + expected start time, persists `Token`, emits Socket.IO `token:created`, and sends `TOKEN_BOOKED` email.
5. **Live Pass, Tracking & Profile:**
   - Customer monitors active tokens vs completed/cancelled/skipped **Token History** in **My Bookings & Token History**, views encrypted QR code passes (`/verify-token`), optionally pushes back or cancels tokens, submits feedback ratings, receives in-app notifications, and updates profile/password in **Account & Profile Settings** (`ProfileView.jsx`).
