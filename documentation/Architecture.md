# QueueLess — System Architecture

## 1. High-Level Architecture
QueueLess follows a decoupled two-portal full-stack architecture backed by a shared Express REST API, Socket.IO real-time engine, Nodemailer SMTP worker, and MongoDB database:

```
+-----------------------------------+       +-----------------------------------+
|      Customer Web Application     |       |     Office & Hospital Panel       |
|  (src/App.jsx, TokenCard, Auth)   |       |  (src/office/OfficeApp.jsx, UI)   |
+-----------------+-----------------+       +-----------------+-----------------+
                  |  REST (Bearer JWT) & Socket.IO            |
                  +---------------------+---------------------+
                                        |
                                        v
+-------------------------------------------------------------------------------+
|                     Express + Socket.IO Server (server/server.js)             |
|                                                                               |
|  Routes: /api/auth | /api/businesses | /api/services | /api/queues            |
|          /api/tokens | /api/qr | /api/analytics | /api/notifications          |
|          /api/office (RBAC + Office Scope Isolated)                           |
|                                                                               |
|  Services: queueService.js | predictionService.js (EWMA) | emailService.js    |
|            socketService.js | auditService.js                                 |
+---------------------------------------+---------------------------------------+
                                        |
              +-------------------------+-------------------------+
              v                                                   v
+----------------------------+                     +-----------------------------+
|    MongoDB (Mongoose)      |                     |   SMTP Server (Nodemailer)  |
| User, Business, Service,   |                     |  Welcome, OTP, Token Booked |
| Queue, Token, Staff,       |                     |  Approaching, Called, Skip, |
| Counter, Otp, EmailLog,    |                     |  Completed, Cancelled       |
| ServiceHistory, AuditLog   |                     +-----------------------------+
+----------------------------+
```

## 2. Key Architectural Design Principles
- **Single Source of Truth:** Both customer-facing routes (`/api/queues`, `/api/tokens`, `/api/businesses`) and office routes (`/api/office/*`) read and mutate the same MongoDB collections via `server/services/queueService.js`.
- **Two-Way Real-Time Synchronization:** Every token booking, call, recall, serve transition, completion, skip, cancellation, or counter update triggers Socket.IO room broadcasts (`queue:<queueId>`, `business:<officeId>`, `token:<tokenId>`, `user:<userId>`, `super_admin`) from `server/services/socketService.js`.
- **Strict Tenant & Role Isolation:**
  - `server/middleware/auth.js` (`verifyToken`, `requireRole`, `resolveOfficeScope`) enforces JWT verification, role tier normalization (`CUSTOMER`, `STAFF`, `ADMIN`, `SUPER_ADMIN` via `server/utils/roles.js`), and office scoping.
  - Non-`SUPER_ADMIN` staff/admins are locked to `req.user.assignedOffice` and staff with `assignedServices` can be department-scoped.
- **Session Isolation in Browser:** Customer portal sessions store tokens under `queueless_auth_token`, while the Office Management Panel stores its isolated token under `queueless_office_token`.
