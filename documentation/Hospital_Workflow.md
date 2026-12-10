# QueueLess — Hospital & Office Operations Workflow

1. **Isolated Office Sign-In (`/office/login`):** Hospital Doctors/Staff (`HOSPITAL_STAFF`, `OFFICE_STAFF`) and Admins (`HOSPITAL_ADMIN`, `OFFICE_ADMIN`) authenticate via `POST /api/auth/office-login` and store session under `queueless_office_token`.
2. **Real-Time Dashboard (`/office/dashboard`):** Displays live MongoDB statistics (Total Today, Waiting, Called, Serving, Completed, Skipped, Cancelled, Avg Wait Time, Active Counters), 7-day traffic chart, service performance, hourly distribution, and AI Wait-Time diagnostics.
3. **Live Patient/Customer Queue (`/office/queue`):** Automatically updates via authenticated Socket.IO rooms (`join_office`, `queue:updated`, `token:created`) whenever customers book tokens:
   - **Call Next / Call Specific Token** -> sets status `calling`, records `calledAt` & counter/staff, sends `TOKEN_CALLED` email + live customer notification.
   - **Recall** -> increments `recallCount`, dispatches `TOKEN_RECALLED` email.
   - **Start Serving** -> sets status `serving`, records `serviceStartedAt`.
   - **Complete** -> sets status `completed`, records `completedAt`, creates `ServiceHistory` record, reindexes remaining queue waits, sends `TOKEN_COMPLETED` email.
   - **Skip / Cancel / Re-queue** -> updates queue state atomically and dispatches corresponding emails.
4. **Departments, Counters, Staff & AI Intelligence:** Admins configure services (`/office/services`), counters (`/office/counters`), doctors/staff (`/office/staff`), and inspect **AI Queue Intelligence** (`/office/analytics`).
