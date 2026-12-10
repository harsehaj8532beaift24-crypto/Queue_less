# QueueLess — AI Queue Intelligence Architecture

All four AI intelligence modules operate inside `server/services/predictionService.js` backed directly by MongoDB (`ServiceHistory`, `Token`, `Queue`, `Counter`, `Service`, `Staff`):

1. **Feature 1 — Wait-Time Prediction Engine (`calculateWaitTimePrediction`):**
   - Extracts chronological completed `ServiceHistory` samples (`serviceDurationMins` in `(0, 180)`).
   - Builds leak-free time features `[1, sin(2*pi*h/24), cos(2*pi*h/24), isWeekend, priorMean]` using only records strictly prior to each timestamp `i`.
   - Fits Ridge-regularized Multivariate Linear Regression (`lambda = 0.75` via normal equations) blended with Exponentially Weighted Moving Average (`EWMA alpha = 0.30`) and empirical Bayesian Time-of-Day band factor (`+-1h`).
   - Outputs `estimatedMins`, `[minEstimatedMins, maxEstimatedMins]`, `expectedServiceStartTime`, `predictedQueueDelayMins`, and `confidenceScore`.
2. **Feature 2 — Intelligent Queue Optimization (`analyzeQueueOptimization`):**
   - Evaluates per-service waiting load, counter utilization %, paused/closed counters, and active staff counts to generate advisory recommendations (`OPEN_COUNTER`, `OVERLOADED_DEPARTMENT`, `LONG_QUEUE_WAIT`, `WORKLOAD_REDISTRIBUTION`). All staff actions require supervisor approval.
3. **Feature 3 — Peak-Hour Forecasting (`forecastPeakDemand`):**
   - Aggregates historical `hourOfDay`, `dayOfWeek`, and department shares to forecast busiest hours, busiest days, and live congestion outlook (`LOW | MODERATE | HIGH | INSUFFICIENT_DATA`).
4. **Feature 4 — Queue Anomaly Detection (`detectQueueAnomalies`):**
   - Applies statistical Z-score thresholding (`mean + 2 * stdDev`) and operational rules to flag unusually long serving durations, excessive waiting times, unstaffed waiting queues (`openCounters === 0`), and office-wide congestion spikes.
