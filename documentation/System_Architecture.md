# QueueLess — System Architecture

## 1. High-Level Architecture
QueueLess uses a decoupled two-portal full-stack architecture connecting a React 19 + Vite SPA frontend with a Node.js + Express REST API, authenticated Socket.IO real-time engine, Nodemailer SMTP worker, Ridge Regression + EWMA Queue Intelligence engine, and MongoDB Atlas / MongoDB:

- **Customer Web Application (`src/App.jsx`, `LoginPage.jsx`, `SignupPage.jsx`, `ProfileView.jsx`, `TokenCard.jsx`, `InfoModal.jsx`):** Uses Bearer JWT stored under `queueless_auth_token` plus Socket.IO handshake authentication.
- **Hospital & Office Panel (`src/office/OfficeApp.jsx`, `/office/*`):** Uses isolated Bearer JWT stored under `queueless_office_token` and role-scoped Socket.IO rooms (`business:<officeId>`, `super_admin`).
- **Backend Server (`server/server.js`):**
  - Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and sliding-window rate limiting (`server/middleware/rateLimiter.js`).
  - Route modules: `/api/auth`, `/api/businesses`, `/api/services`, `/api/queues`, `/api/tokens`, `/api/qr`, `/api/analytics`, `/api/notifications`, `/api/office`.
  - Services: `queueService.js`, `predictionService.js` (AI Queue Intelligence), `socketService.js`, `emailService.js`, `emailTemplates.js`, `auditService.js`.
  - MongoDB models (`server/models/`): `User`, `Otp`, `Business`, `Office`, `Service`, `Queue`, `Token`, `Staff`, `Counter`, `Notification`, `EmailLog`, `ServiceHistory`, `Feedback`, `AuditLog`.
