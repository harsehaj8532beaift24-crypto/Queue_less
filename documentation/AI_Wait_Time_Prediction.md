# QueueLess — AI Waiting-Time Prediction Engine

## 1. Overview & Motivation
Rather than relying on static hardcoded service durations or synthetic traffic arrays, QueueLess computes queue wait-time forecasts (`server/services/predictionService.js`) directly from completed service records stored in MongoDB (`ServiceHistory`).

## 2. Forecasting Algorithm (`calculateWaitTimePrediction`)

1. **Historical Data Extraction:** Queries up to the latest `100` completed `ServiceHistory` documents for `(businessId, serviceId)`, filtering corrupted outliers (`serviceDurationMins <= 0 || >= 180`).
2. **Exponentially Weighted Moving Average (EWMA):**
   - Sorts samples chronologically (oldest to newest) and applies EWMA with smoothing factor `alpha = 0.30`:
     `EWMA_t = alpha * D_t + (1 - alpha) * EWMA_{t-1}`
   - Recent service completions carry higher weight than older sessions, allowing wait forecasts to respond quickly to shifts in staff pace or case complexity.
3. **Time-of-Day Band Ratio (Bayesian Shrinkage):**
   - Extracts historical durations within `[hourOfDay - 1, hourOfDay, hourOfDay + 1]`.
   - When at least 3 hour-band samples exist, computes empirical factor `clamp(bandMean / overallMean, 0.75, 1.50)` and blends with Bayesian shrinkage `n / (n + 5)` toward `1.0` so small samples do not overfit.
4. **Parallel Counter & Party Adjustment:**
   - Computes base wait `(peopleAhead * adjustedEwma) / max(1, activeCounters)`.
   - Scales by `+25%` per extra party member (`partySize > 1`), blends queue `peakMultiplier`, and applies a `0.65` multiplier for verified priority tokens.
5. **Prediction Uncertainty Interval & Confidence Scoring:**
   - Computes population standard deviation (`stdDevMins`) and Coefficient of Variation (`CV = stdDev / mean`).
   - Outputs `[minEstimatedMins, maxEstimatedMins]` bounds alongside `estimatedMins`.
   - Computes `confidenceScore` (scaled from sample depth toward 35 records and `1 - CV` consistency, 68–97% when data-driven; 55–78% when falling back to configured baseline).
6. **UI & Diagnostics Integration:**
   - Booked tokens store `predictionMeta` on `Token` and render wait intervals & confidence scores in `src/components/TokenCard.jsx`.
   - Office dashboards query `GET /api/analytics/prediction-model?businessId=...` (`getPredictionModelSummary`) to display per-service EWMA vs configured baselines, sample counts, and explicit limitations in `src/office/pages/OfficeDashboardPage.jsx`.

## 3. Documented Scope & Limitations
- **Cold Start Fallback:** Services with fewer than 3 completed `ServiceHistory` records fall back to the configured `service.averageServiceMinutes` until real history accumulates.
- **Shock Events:** Sudden staff counter closures, unlogged emergency interruptions, or walk-in surges after token booking can cause realized wait times to exceed the predicted range.
- **No Unbounded Complexity Assumptions:** The model uses queue-level service durations and time-of-day rather than individual clinical/legal dossier complexity.
