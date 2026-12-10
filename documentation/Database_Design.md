# QueueLess — Database Design & Schema Reference

All Mongoose schemas reside in `server/models/` and are exported through `server/models/index.js`.

## Collections Overview

1. **`User` (`User.js`):** `name`, `email` (unique), `passwordHash` (`bcryptjs`, `select: false`), `role`, `phone`, `accountStatus` (`ACTIVE | INACTIVE | SUSPENDED`), `assignedOffice` ref, `assignedCounter`, `lastLoginAt`, reset password hash/expiry.
2. **`Otp` (`Otp.js`):** `email`, `user` ref, `purpose` (`LOGIN`), `otpHash` (SHA-256), `expiresAt` (MongoDB TTL `expireAfterSeconds: 0`), `attempts`, `maxAttempts`, `usedAt`, `resendCount`, `lastSentAt`, `requestCount`, `windowStartedAt`.
3. **`Business` / `Office` (`Business.js`, `Office.js`):** Shared collection for hospitals, banks, clinics, and service branches (`name`, `officeCode`, `category`, `address`, `city`, `contactEmail`, `contactPhone`, `numberOfCounters`, `operatingHours`, `status`, `isActive`).
4. **`Service` (`Service.js`):** Departments and services per office (`business` ref, `name`, `description`, `prefix`, `averageServiceMinutes`, `availability`, `isActive`, `tokenConfig`).
5. **`Queue` (`Queue.js`):** Live queue counters per service (`business` ref, `service` ref, `status`, `currentServingToken` ref, `activeCounters`, `totalCounters`, `peakMultiplier`, `currentSequenceNumber`).
6. **`Token` (`Token.js`):** Queue tickets (`tokenNumber` unique, `sequenceNumber`, `queue`, `business`, `service`, `user`, `customerName`, `phone`, `customerEmail`, `status` [`waiting`, `calling`, `serving`, `completed`, `cancelled`, `skipped`], `assignedCounter`, `assignedCounterId`, `assignedStaff`, `assignedDoctor`, `position`, `peopleAhead`, `estimatedWaitMinutes`, `predictionMeta` [`minEstimatedMins`, `maxEstimatedMins`, `expectedServiceStartTime`, `predictedQueueDelayMins`, `confidenceScore`, `predictionMethod`, `sampleSize`, `isDataDriven`], `qrCodeData`, `qrTokenHash`, lifecycle timestamps).
7. **`Staff` (`Staff.js`):** Staff & doctor profiles (`user`, `office`, `assignedCounter`, `assignedServices`, `specialization`, `isDoctor`, `status`).
8. **`Counter` (`Counter.js`):** Physical desks/cabins (`office`, `counterNumber` Number, `name`, `assignedStaff`, `assignedService`, `status` [`OPEN`, `BUSY`, `PAUSED`, `CLOSED`], `currentToken`).
9. **`ServiceHistory` (`ServiceHistory.js`):** Completed queue metrics (`waitDurationMins`, `serviceDurationMins`, `hourOfDay`, `dayOfWeek`, `status`) powering analytics and AI Queue Intelligence.
10. **`EmailLog` (`EmailLog.js`):** Deduplicated SMTP delivery log (`eventKey` unique, `user`, `token` optional, `office`, `email`, `notificationType`, `deliveryStatus`, `attempts`, `messageId`, `errorMessage`, `sentAt`).
11. **`Notification`, `Feedback`, `AuditLog`:** Real-time alerts, visitor ratings, and RBAC operational audit logs.
