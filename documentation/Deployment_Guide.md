# QueueLess — Production Deployment Guide

## 1. Environment Split (Frontend vs Backend)
QueueLess is configured for decoupled cloud hosting (e.g., **Vercel** for the React/Vite SPA frontend + **Render / Railway** for the Node/Express/Socket.IO backend + **MongoDB Atlas** for the database):

### Frontend (`vercel.json` + `.env.example`)
- `vercel.json` builds `dist/` via `npm run build` and rewrites all client routes (`/office/*`, `/verify-token`, `/token/*`) to `/index.html`.
- Set Vercel environment variables:
  - `VITE_API_URL=https://<your-backend-domain>/api`
  - `VITE_SOCKET_URL=https://<your-backend-domain>`
- When `import.meta.env.PROD` is true (`vite build`), demo login shortcuts in `AuthPage.jsx`, `AuthModal.jsx`, and `OfficeLoginPage.jsx` are automatically omitted.

### Backend (`render.yaml` + `server/.env.example`)
- Configure Render / Node service with `rootDir: server`, `buildCommand: npm install`, `startCommand: npm start`, `healthCheckPath: /api/health`.
- Required production environment variables:
  - `NODE_ENV=production` (disables `/api/auth/demo-accounts` with HTTP `404` and enforces strict production CORS + `FRONTEND_URL` resolution)
  - `MONGO_URI=mongodb+srv://<user>:<password>@<cluster>/queueless?retryWrites=true&w=majority`
  - `JWT_SECRET=<strong-random-64-char-secret>`
  - `JWT_EXPIRE=7d`
  - `FRONTEND_URL=https://<your-frontend-domain>`
  - `CLIENT_URL=https://<your-frontend-domain>`
  - `CORS_ORIGINS=https://<your-frontend-domain>`
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME=QueueLess`

## 2. Deployment Checklist (Before Going Live)
1. Provision a **MongoDB Atlas** cluster and whitelist backend egress IPs (or VPC peering).
2. Configure **SMTP credentials** (e.g., Gmail App Password, Brevo, SendGrid, or Amazon SES) and verify `/api/office/email-status`.
3. Seed initial offices, services, queues, and Super Admin credentials (`npm run server:seed`), then change default passwords immediately.
4. Confirm `GET /api/health` returns `{ status: "ok", database: "Connected" }`.
