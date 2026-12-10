# QueueLess — Admin & Super Admin Workflow

1. **Role Scopes:**
   - `OFFICE_ADMIN` / `HOSPITAL_ADMIN`: Full operational control, user CRUD (`/office/users`), services, staff, counters, analytics, email logs, and audit logs scoped strictly to their assigned office (`resolveOfficeScope`).
   - `SUPER_ADMIN`: Unscoped visibility across all hospitals/offices (`/office/super-stats`, `/office/settings`), office registration/activation/suspension (`POST /api/office/offices`, `PATCH /api/office/offices/:officeId/status`), Office Admin assignment, and cross-office user directory.
2. **Manage Users Console (`/office/users`):**
   - Lists real MongoDB users without exposing `passwordHash`, enriched with per-user token booking counts.
   - Supports search (name, email, phone), role/status filtering, Create/Edit `<dialog>` forms (`POST` / `PATCH /api/office/users`), Activate/Deactivate/Suspend toggles (`PATCH /api/office/users/:userId/status`), User Token History inspection (`GET /api/office/users/:userId/tokens`), and safe Delete (`DELETE /api/office/users/:userId` preventing self-deletion).
3. **Monitoring & Governance:** Admins inspect `AuditLog` entries (`/office/history`) and `EmailLog` delivery status + SMTP connectivity (`/office/settings`).
