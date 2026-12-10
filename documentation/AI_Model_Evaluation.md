# QueueLess — AI Model Evaluation & Limitations

## 1. Chronological Validation Methodology (No Data Leakage)
To eliminate future outcome leakage in time-ordered service records:
- `evaluateServiceDurationModel` (`server/services/predictionService.js`) sorts completed `ServiceHistory` documents chronologically (`date ASC`).
- Rolling prior duration (`priorMean`) at index `i` averages strictly over indices `0 .. i - 1`.
- The dataset is split chronologically: **first 75% Training Set**, **final 25% Held-Out Test Set** (`MIN_REGRESSION_EVAL_SAMPLES = 12`).

## 2. Evaluation Metrics
For each service with `>= 12` historical samples, the backend computes real out-of-sample test metrics:
- **MAE (Mean Absolute Error, minutes):** Average absolute difference `|y_pred - y_true|` over held-out test completions.
- **RMSE (Root Mean Squared Error, minutes):** Square root of mean squared prediction error on the held-out split.
- **Baseline MAE Comparison:** Compares Ridge Regression test MAE against static configured `service.averageServiceMinutes`.

Metrics are served dynamically at `GET /api/analytics/prediction-model` and `GET /api/office/ai-intelligence` and displayed inside the **AI Queue Intelligence** panel on `/office/analytics`.

## 3. Insufficient-Data Fallback & Limitations
- When fewer than `12` completed records exist, evaluation explicitly returns `status: "INSUFFICIENT_HISTORICAL_DATA"` with `maeMins: null, rmseMins: null` (never fabricated accuracy metrics).
- When `3–11` samples exist, predictions transparently fall back to EWMA (`alpha = 0.30`) + Time-of-Day band ratio. When `< 3`, configured `service.averageServiceMinutes` is used.
- **Known Limitations:** Unscheduled counter closures, multi-service staff context switching, and sudden walk-in spikes after token creation can shift realized durations outside the confidence interval.
