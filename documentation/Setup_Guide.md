# QueueLess — Local Setup & Developer Guide

## 1. Prerequisites
- **Node.js** `>= 20.x` (verified with Node `v24.16.0` and npm `11.13.0`)
- **MongoDB** running locally on `127.0.0.1:27017` OR a MongoDB Atlas connection string

## 2. Installation
```bash
# 1. Install root (frontend) dependencies
npm install

# 2. Install backend server dependencies (includes Jest & Supertest devDependencies)
cd server
npm install
cd ..
```

## 3. Environment Configuration
1. Copy `server/.env.example` to `server/.env` and configure:
   - `MONGO_URI` (default `mongodb://127.0.0.1:27017/queueless`)
   - `JWT_SECRET`
   - Optional SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME=QueueLess`)
2. (Optional) Copy `.env.example` to `.env` if pointing the Vite frontend at a non-proxy backend URL (`VITE_API_URL`, `VITE_SOCKET_URL`). Locally, Vite proxies `/api` and `/socket.io` directly to `http://localhost:5000`.

## 4. Database Seeding
```bash
npm run server:seed
```
Seeds default offices (hospitals & service centers), departments/services, queues, counters, staff, historical `ServiceHistory` analytics records, and initial accounts.

## 5. Running the Application
Open two terminals at the project root:
```bash
# Terminal 1 — Backend API & Socket.IO Server (port 5000)
npm run dev:server

# Terminal 2 — Frontend Vite Dev Server (port 5173)
npm run dev
```
- Customer Portal: `http://localhost:5173`
- Office & Hospital Panel: `http://localhost:5173/office/login`

## 6. Running Tests & Quality Checks
```bash
# Jest + Supertest integration suite (Auth, Welcome Email, OTP, Admin Users, Queue & AI)
npm test

# Standalone end-to-end verification suites
npm run server:test
node server/tests/test_office_panel.js
node server/tests/test_email_notifications.js
node server/tests/test_two_way_hospital_flow.js

# Frontend build & lint
npm run build
npm run lint
```
