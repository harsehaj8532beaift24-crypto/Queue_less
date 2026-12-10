# QueueLess — Project Overview

## 1. Purpose
**QueueLess** is a full-stack Smart Queue Management System designed to eliminate physical waiting lines across hospitals, clinics, banks, municipal/public offices, and service centers. Customers browse live venues and departments, book virtual queue tokens with QR digital passes, track queue movement in real time, and receive automated email alerts. Concurrently, office and hospital staff manage live queues, counters, services, staff/doctors, users, and analytics from a dedicated Office Management Panel.

## 2. Core User Personas & Capabilities

| Role Tier | Roles Supported | Key Capabilities |
| :--- | :--- | :--- |
| **Customer** | `CUSTOMER` (`customer`) | Register/login (Password or Email OTP), welcome email, browse offices & departments, book tokens, view QR digital pass (`/verify-token`), track waiting position, submit post-service feedback, receive SMTP lifecycle emails. |
| **Office / Hospital Staff** | `OFFICE_STAFF`, `HOSPITAL_STAFF` (`staff`) | Isolated login (`/office/login`), view assigned office/department queue, issue walk-in tokens, Call Next / Call Specific / Recall / Start Serving / Complete / Skip / Cancel / Requeue tokens, toggle counter status. |
| **Office / Hospital Admin** | `OFFICE_ADMIN`, `HOSPITAL_ADMIN` (`admin`) | All staff operations for their assigned office plus: Manage Users (`/office/users`), Manage Services, Manage Staff, Manage Counters, Office Settings, Email Logs/Status, AI Prediction diagnostics, Analytics, and Audit Logs. |
| **Super Admin** | `SUPER_ADMIN` | Cross-office system visibility across all hospitals/offices, create/activate/suspend offices, assign Office Admins, inspect platform-wide analytics, manage users across offices. |

## 3. Technology Stack
- **Frontend:** React 19 (`^19.2.8`), Vite (`^8.2.0`), Lucide Icons, `qrcode`, `html5-qrcode`, `socket.io-client`.
- **Backend:** Node.js (ES Modules), Express (`^4.21.2`), Socket.IO (`^4.8.1`), Mongoose (`^8.12.1`), JWT (`jsonwebtoken`), `bcryptjs`, Nodemailer (`^10.6.3`), `qrcode`.
- **Database:** MongoDB / MongoDB Atlas (`server/config/db.js`).
- **Testing:** Jest + Supertest (`server/tests/jest/*.test.js`) alongside end-to-end verification scripts (`server/tests/verify_system.js`, `test_office_panel.js`, `test_email_notifications.js`, `test_two_way_hospital_flow.js`, `test_live_flow.js`).
