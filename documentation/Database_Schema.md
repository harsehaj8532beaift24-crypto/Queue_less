# QueueLess — Database Schema Reference

All Mongoose schemas live in `server/models/` and are exported via `server/models/index.js`.

## 1. Models Summary

| Model | File | Purpose & Key Fields |
| :--- | :--- | :--- |
| **User** | `server/models/User.js` | User identity & RBAC (`name`, `email` unique, `passwordHash` `select: false`, `role`, `phone`, `accountStatus` [`ACTIVE`, `INACTIVE`, `SUSPENDED`], `assignedOffice`, `assignedCounter`, `lastLoginAt`, password reset fields). Passwords hashed with `bcryptjs` (salt rounds: 10). |
| **Otp** | `server/models/Otp.js` | Single-use Email OTP login codes (`email`, `user`, `purpose`, SHA-256 `otpHash`, TTL-indexed `expiresAt`, `attempts`, `maxAttempts`, `usedAt`, `resendCount`, `lastSentAt`, `requestCount`, `windowStartedAt`). |
| **Business / Office** | `server/models/Business.js` & `Office.js` | Venue/hospital/branch entity (`name`, `officeCode`, `category`, `address`, `city`, `contactEmail`, `contactPhone`, `numberOfCounters`, `operatingHours`, `status`, `isActive`, `admin`). `Office.js` shares the `businesses` collection. |
| **Service** | `server/models/Service.js` | Department/service per office (`business`, `name`, `description`, `prefix`, `averageServiceMinutes`, `availability`, `isActive`, `tokenConfig`). |
| **Queue** | `server/models/Queue.js` | Active daily queue counter per service (`business`, `service`, `name`, `status` [`active`, `paused`, `closed`], `currentServingToken`, `activeCounters`, `totalCounters`, `peakMultiplier`, `currentSequenceNumber`). |
| **Token** | `server/models/Token.js` | Virtual & walk-in tokens (`tokenNumber` unique, `sequenceNumber`, `queue`, `business`, `service`, `user`, `customerName`, `phone`, `customerEmail`, `status` [`waiting`, `calling`, `serving`, `completed`, `cancelled`, `skipped`], `assignedCounter`, `assignedCounterId`, `assignedStaff`, `assignedDoctor`, `position`, `peopleAhead`, `estimatedWaitMinutes`, `predictionMeta`, `qrCodeData`, `qrTokenHash`, lifecycle timestamps `joinedAt`, `calledAt`, `serviceStartedAt`, `completedAt`, `cancelledAt`). |
| **Staff** | `server/models/Staff.js` | Office staff & doctors (`user`, `office`, `name`, `email`, `assignedCounter`, `assignedServices`, `specialization`, `isDoctor`, `status`). |
| **Counter** | `server/models/Counter.js` | Physical counters/cabins (`office`, `counterNumber`, `name`, `assignedStaff`, `assignedService`, `status` [`OPEN`, `BUSY`, `PAUSED`, `CLOSED`], `currentToken`). |
| **ServiceHistory** | `server/models/ServiceHistory.js` | Completed/processed token historical metrics (`token`, `business`, `service`, `queue`, `waitDurationMins`, `serviceDurationMins`, `hourOfDay`, `dayOfWeek`, `status`) feeding analytics & EWMA wait-time AI predictions. |
| **EmailLog** | `server/models/EmailLog.js` | Deduplicated SMTP audit trail (`eventKey` unique, `user`, `token` optional, `office`, `email`, `notificationType` [`TOKEN_*`, `WELCOME_EMAIL`, `EMAIL_OTP`], `deliveryStatus` [`PENDING`, `SENT`, `FAILED`, `SKIPPED_*`], `attempts`, `messageId`, `sentAt`). |
| **Notification** | `server/models/Notification.js` | In-app notifications pushed to authenticated users via Socket.IO. |
| **Feedback** | `server/models/Feedback.js` | Customer star ratings & comments (`token`, `office`, `service`, `user`, `rating`, `comment`). |
| **AuditLog** | `server/models/AuditLog.js` | Security and operational audit trail (`actor`, `office`, `action`, `entityType`, `entityId`, `summary`, `details`). |
