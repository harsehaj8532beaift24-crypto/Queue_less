# QueueLess — Office & Hospital Management Panel

## 1. Portal Routes (`src/office/OfficeApp.jsx`)
The Office Management Panel operates independently from the customer portal at `/office/*` with an isolated sidebar (`src/office/components/OfficeLayout.jsx`) and JWT session (`queueless_office_token`):

- `/office/login` — Dedicated Staff / Admin / Super Admin login (`OfficeLoginPage.jsx`). Demo credential shortcuts are gated behind `import.meta.env.DEV` and hidden in production.
- `/office/dashboard` — Real MongoDB KPIs (Total Today, Waiting, Serving, Completed, Skipped, Avg Wait Time, Active Counters, Peak Hours), 7-day daily traffic chart, service performance chart, hourly load, active queue snapshot, Super Admin overview, and EWMA AI model diagnostics (`OfficeDashboardPage.jsx`).
- `/office/queue` — Real-time Live Queue workbench (`OfficeQueuePage.jsx`) with Socket.IO updates, search/status/department filters, Walk-In Token issuance, Call Next, Call Specific Token, Recall, Start Serving, Complete, Skip, Cancel, Requeue, and priority review.
- `/office/services` — Department & Service CRUD + availability toggles (`OfficeServicesPage.jsx`).
- `/office/counters` — Physical Counter/Doctor Cabin allocation & status controls (`OfficeCountersPage.jsx`).
- `/office/staff` — Doctors & Staff management and service assignment (`OfficeStaffPage.jsx`, Admin+).
- `/office/users` — Full Admin **Manage Users** console (`OfficeUsersPage.jsx`, Admin+): search, filter by role/status, create/edit users (`<dialog>`), activate/deactivate/suspend toggle, view full token booking history (`GET /api/office/users/:userId/tokens`), and delete accounts with confirmation.
- `/office/analytics` — Operational analytics & throughput charts (`OfficeAnalyticsPage.jsx`, Admin+).
- `/office/history` — Completed ServiceHistory & AuditLog viewer (`OfficeHistoryPage.jsx`).
- `/office/settings` — Office details, Super Admin multi-office management, SMTP configuration status check, and Email delivery logs (`OfficeSettingsPage.jsx`, Admin+).

## 2. Two-Way Real-Time Workflow
1. Customer books token (`POST /api/queues/:queueId/join`) -> Token saved in MongoDB, `TOKEN_BOOKED` email sent, Socket.IO broadcasts `token:created` & `queue:updated`.
2. Hospital/Office `/office/queue` updates live without refresh.
3. Staff clicks **Call Next** or **Call** -> Token transitions to `calling`, counter assigned, `TOKEN_CALLED` email queued, `token:called` pushed to customer pass.
4. Staff clicks **Start Serving** (`serving`), then **Complete** (`completed`) -> `ServiceHistory` record created, queue positions & EWMA waits recomputed, `TOKEN_COMPLETED` email dispatched.
