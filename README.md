# QueueLess — Smart Virtual Queue Management System

QueueLess is a full-stack smart queue management platform connecting **customers/patients** and **hospital/office staff** through a single MongoDB database, real-time **Socket.IO** engine, automated **Nodemailer SMTP** notifications, **Email OTP** authentication, an **Admin Manage Users** console, and an **EWMA + Time-of-Day AI waiting-time predictor**.

---

## Core Modules

### 1. Customer & Patient Portal (`/`)
- Browse live venues, hospital departments, service counters, and real-time queue loads.
- **Authentication:** Registration with automatic **Welcome Email**, password login (`bcryptjs` + JWT), and passwordless **Email OTP Login** (`POST /api/auth/otp/request` & `/verify`) with resend cooldown and attempt lockout.
- **Virtual Token Booking & Digital QR Pass:** Instant token generation, live queue position tracking (`WAITING` -> `CALLED` -> `SERVING` -> `COMPLETED`), estimated wait range & confidence score, downloadable QR pass, and feedback submission.

### 2. Dedicated Office & Hospital Management Panel (`/office/*`)
- **Isolated Portal & RBAC:** Supports `OFFICE_STAFF`, `HOSPITAL_STAFF`, `OFFICE_ADMIN`, `HOSPITAL_ADMIN`, and `SUPER_ADMIN` with office/department scoping.
- **Live Queue Workbench (`/office/queue`):** Two-way Socket.IO updates without page refresh; Walk-In issuance, **Call Next**, **Call Specific Token**, **Recall**, **Start Serving**, **Complete**, **Skip**, **Cancel**, **Requeue**, and priority verification.
- **Manage Users (`/office/users`):** Restricted to Admins & Super Admins. Full user directory with search, role/status filtering, Create/Edit/Activate/Deactivate/Delete controls, and per-user token booking history.
- **Departments, Counters, Staff, Analytics & Settings:** Manage services (`/office/services`), counters/cabins (`/office/counters`), doctors/staff (`/office/staff`), analytics (`/office/analytics`), service/audit history (`/office/history`), and SMTP health/email logs (`/office/settings`).

### 3. SMTP Email Notifications (`server/services/emailService.js`)
- Powered by Nodemailer configured exclusively via environment variables (`SMTP_*`, `EMAIL_*`).
- Sends responsive HTML + plain-text emails with retry & `EmailLog` deduplication for:
  - Welcome Email after registration
  - Single-use Email OTP Login codes
  - Token Booked, Token Approaching, Token Called/Recalled, Token Skipped, Token Completed, and Token Cancelled.

### 4. AI Waiting-Time Prediction (`server/services/predictionService.js`)
- Combines **Exponentially Weighted Moving Average (`alpha = 0.30`)** over up to 100 completed MongoDB `ServiceHistory` records with an empirical **Time-of-Day** band ratio (Bayesian shrinkage), sample standard deviation confidence bands (`minEstimatedMins`–`maxEstimatedMins`), and transparent model diagnostics (`GET /api/analytics/prediction-model`).

---

## Project Structure

```text
Queue_less-main/
├── src/                        # React 19 + Vite frontend
│   ├── api/client.js           # REST + Socket.IO API client (VITE_API_URL / proxy)
│   ├── components/             # Customer UI (AuthPage, AuthModal, TokenCard, VenueModal, Footer...)
│   └── office/                 # Office Panel (/office/dashboard, queue, users, staff, services...)
├── server/                     # Node.js + Express + Socket.IO backend (ESM)
│   ├── config/db.js            # MongoDB connection manager
│   ├── controllers/            # authController, officeController, queueController, analyticsController...
│   ├── middleware/             # verifyToken, requireRole, resolveOfficeScope, errorHandler
│   ├── models/                 # User, Otp, Business, Service, Queue, Token, Staff, Counter, ServiceHistory, EmailLog...
│   ├── routes/                 # Express routers (/api/auth, /api/office, /api/queues, /api/tokens, /api/analytics...)
│   ├── services/               # queueService, predictionService, emailService, emailTemplates, socketService, auditService
│   ├── seed/seed.js            # Clean database initializer
│   └── tests/
│       ├── jest/               # Jest + Supertest integration suites (auth, adminUsers, queueAndAi)
│       └── *.js                # E2E verification scripts (verify_system, test_office_panel, email, hospital flow)
├── documentation/              # Complete 12-file technical & evaluation documentation set
├── vercel.json                 # Vercel SPA rewrite configuration
├── render.yaml                 # Render backend deployment blueprint
└── .env.example                # Frontend Vite environment template
```

---

## Quick Start

```bash
# Install dependencies
npm install
npm --prefix server install

# Configure environment variables
cp server/.env.example server/.env

# Seed database
npm run server:seed

# Start backend (port 5000) & frontend (port 5173)
npm run dev:server
npm run dev
```

## Testing & Verification

```bash
npm test                                       # Run Jest + Supertest integration suites
npm run server:test                            # Run core system verification script
node server/tests/test_office_panel.js         # Office Panel & RBAC verification
node server/tests/test_email_notifications.js  # SMTP email templates & logging verification
node server/tests/test_two_way_hospital_flow.js # Customer <-> Hospital real-time flow
npm run build                                  # Production Vite build check
npm run lint                                   # Oxlint static check
```

## Documentation Index
See [documentation/](file:///c:/Users/ASUS/Downloads/Queue_less-main%20(1)/Queue_less-main/documentation) for the full documentation set:
- [Project Overview](documentation/Project_Overview.md)
- [System Architecture](documentation/System_Architecture.md)
- [Database Design](documentation/Database_Design.md)
- [API Documentation](documentation/API_Documentation.md)
- [Authentication & Security](documentation/Authentication.md)
- [SMTP Configuration](documentation/SMTP_Configuration.md)
- [Customer Workflow](documentation/Customer_Workflow.md)
- [Hospital Workflow](documentation/Hospital_Workflow.md)
- [Admin Workflow](documentation/Admin_Workflow.md)
- [AI Architecture](documentation/AI_Architecture.md)
- [AI Model Evaluation](documentation/AI_Model_Evaluation.md)
- [Testing Report](documentation/Testing_Report.md)
- [Deployment Guide](documentation/Deployment_Guide.md)
- [Setup Guide](documentation/Setup_Guide.md)
- [Team Contribution](documentation/Team_Contribution.md)
