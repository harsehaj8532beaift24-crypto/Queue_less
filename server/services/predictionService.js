import mongoose from 'mongoose';
import ServiceHistory from '../models/ServiceHistory.js';
import Service from '../models/Service.js';
import Queue from '../models/Queue.js';
import Token from '../models/Token.js';
import Counter from '../models/Counter.js';
import Staff from '../models/Staff.js';

const EWMA_ALPHA = 0.3;
const MAX_HISTORY_SAMPLES = 150;
const MIN_REGRESSION_EVAL_SAMPLES = 12;

export const AI_MODEL_LIMITATIONS = [
  'Cold start fallback: services with fewer than 12 historical completions skip Ridge regression train/test evaluation and transparently fall back to EWMA (3+ samples) or configured service defaults.',
  'Walk-in surges and unscheduled counter closures occurring after token generation can widen realized waiting times beyond the confidence interval.',
  'Regression features are strictly limited to historical time-of-day, day-of-week, and prior rolling durations so no future outcome leakage occurs.',
];

/**
 * Exponentially Weighted Moving Average (chronological order: oldest -> newest).
 */
export function computeEwma(values, alpha = EWMA_ALPHA) {
  if (!values || values.length === 0) return null;
  let ewma = values[0];
  for (let i = 1; i < values.length; i++) {
    ewma = alpha * values[i] + (1 - alpha) * ewma;
  }
  return Math.round(ewma * 10) / 10;
}

function computeSpread(values) {
  if (!values || values.length === 0) {
    return { mean: 0, stdDev: 0, cv: 0.3 };
  }
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  if (values.length < 2) {
    return { mean, stdDev: mean * 0.25, cv: 0.25 };
  }
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  const stdDev = Math.sqrt(variance);
  const cv = mean > 0 ? Math.min(0.85, stdDev / mean) : 0.3;
  return { mean, stdDev, cv };
}

/**
 * Builds leak-free regression features for a historical record using ONLY prior history.
 */
function buildFeatures(hourOfDay, dayOfWeek, priorMean) {
  const hour = Number.isFinite(hourOfDay) ? hourOfDay : 12;
  const dow = Number.isFinite(dayOfWeek) ? dayOfWeek : 2;
  const rad = (2 * Math.PI * hour) / 24;
  const isWeekend = dow === 0 || dow === 6 ? 1 : 0;
  return [1, Math.sin(rad), Math.cos(rad), isWeekend, priorMean];
}

/**
 * Fits Ridge-regularized Multivariate Linear Regression via normal equations:
 *   w = (X^T X + lambda I)^(-1) X^T y
 */
function fitRegression(X, y, lambda = 0.75) {
  if (!X.length || X.length !== y.length) return null;
  const d = X[0].length;
  const A = Array.from({ length: d }, () => Array(d).fill(0));
  const b = Array(d).fill(0);

  for (let row = 0; row < X.length; row++) {
    const xi = X[row];
    const yi = y[row];
    for (let i = 0; i < d; i++) {
      b[i] += xi[i] * yi;
      for (let j = 0; j < d; j++) {
        A[i][j] += xi[i] * xi[j];
      }
    }
  }
  // Regularize non-intercept coefficients
  for (let i = 1; i < d; i++) {
    A[i][i] += lambda;
  }
  A[0][0] += 1e-4;

  // Gauss-Jordan elimination on [A | b]
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let r = col + 1; r < d; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= d; j++) M[col][j] /= div;
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= d; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[d]);
}

function predictWithWeights(weights, features) {
  if (!weights) return null;
  const pred = weights.reduce((sum, w, idx) => sum + w * features[idx], 0);
  return Number.isFinite(pred) ? Math.max(1, pred) : null;
}

/**
 * Evaluates Ridge Regression chronologically (first 75% train, last 25% held-out test)
 * without future data leakage. Computes real MAE and RMSE.
 */
export function evaluateServiceDurationModel(chronologicalHistories, defaultMinutes = 10) {
  const n = chronologicalHistories?.length || 0;
  if (n < MIN_REGRESSION_EVAL_SAMPLES) {
    return {
      status: 'INSUFFICIENT_HISTORICAL_DATA',
      modelType: 'Ridge Multivariate Regression + EWMA',
      totalSamples: n,
      requiredForEvaluation: MIN_REGRESSION_EVAL_SAMPLES,
      trainSamples: 0,
      testSamples: 0,
      maeMins: null,
      rmseMins: null,
      baselineMaeMins: null,
      weights: null,
    };
  }

  // Build progressive prior mean strictly up to i - 1 to prevent future leakage
  let runningSum = 0;
  const rowsX = [];
  const rowsY = [];
  for (let i = 0; i < n; i++) {
    const h = chronologicalHistories[i];
    const priorMean = i > 0 ? runningSum / i : defaultMinutes;
    const hour = typeof h.hourOfDay === 'number' ? h.hourOfDay : new Date(h.date || Date.now()).getHours();
    const dow = typeof h.dayOfWeek === 'number' ? h.dayOfWeek : new Date(h.date || Date.now()).getDay();
    rowsX.push(buildFeatures(hour, dow, priorMean));
    rowsY.push(h.serviceDurationMins);
    runningSum += h.serviceDurationMins;
  }

  const splitIdx = Math.max(8, Math.floor(n * 0.75));
  const trainX = rowsX.slice(0, splitIdx);
  const trainY = rowsY.slice(0, splitIdx);
  const testX = rowsX.slice(splitIdx);
  const testY = rowsY.slice(splitIdx);

  const weights = fitRidgeRegression(trainX, trainY);
  const trainMean = trainY.reduce((a, b) => a + b, 0) / trainY.length;

  let absErrSum = 0;
  let sqErrSum = 0;
  let baseAbsErrSum = 0;

  for (let k = 0; k < testX.length; k++) {
    const yTrue = testY[k];
    const yPred = predictWithWeights(weights, testX[k]) ?? trainMean;
    const err = Math.abs(yPred - yTrue);
    absErrSum += err;
    sqErrSum += err * err;
    baseAbsErrSum += Math.abs(defaultMinutes - yTrue);
  }

  const testCount = Math.max(1, testX.length);
  const maeMins = Math.round((absErrSum / testCount) * 100) / 100;
  const rmseMins = Math.round(Math.sqrt(sqErrSum / testCount) * 100) / 100;
  const baselineMaeMins = Math.round((baseAbsErrSum / testCount) * 100) / 100;

  // Refit full-history weights on all chronological samples for live inference
  const liveWeights = fitRidgeRegression(rowsX, rowsY) || weights;

  return {
    status: 'EVALUATED',
    modelType: 'Ridge Multivariate Regression (Chronological 75/25 Split)',
    totalSamples: n,
    requiredForEvaluation: MIN_REGRESSION_EVAL_SAMPLES,
    trainSamples: trainX.length,
    testSamples: testX.length,
    maeMins,
    rmseMins,
    baselineMaeMins,
    weights: liveWeights,
  };
}

/**
 * AI Feature 1: Wait-Time Prediction using Ridge Regression + EWMA + Time-of-Day factors.
 */
export async function calculateWaitTimePrediction({
  businessId,
  serviceId,
  peopleAhead = 0,
  activeCounters = 1,
  defaultServiceMinutes = 10,
  peakMultiplier = 1.0,
  isPriority = false,
  partySize = 1,
  targetHour = new Date().getHours(),
  targetDayOfWeek = new Date().getDay(),
}) {
  const now = new Date();
  if (peopleAhead <= 0) {
    return {
      estimatedMins: 0,
      minEstimatedMins: 0,
      maxEstimatedMins: 0,
      expectedServiceStartTime: now.toISOString(),
      predictedQueueDelayMins: 0,
      confidenceScore: 98,
      queueVelocity: 'High',
      recommendation: 'Your turn is next! Please proceed directly to the service counter.',
      avgServiceTimeUsed: defaultServiceMinutes,
      ewmaServiceMins: defaultServiceMinutes,
      timeOfDayFactor: 1.0,
      stdDevMins: 0,
      predictionMethod: 'Immediate Turn (Zero Queue Ahead)',
      isDataDriven: true,
      sampleSize: 0,
      evaluation: {
        status: 'IMMEDIATE_TURN',
        maeMins: null,
        rmseMins: null,
      },
    };
  }

  const safeCounters = Math.max(1, activeCounters);
  let actualAvgMins = defaultServiceMinutes;
  let ewmaServiceMins = defaultServiceMinutes;
  let regressionServiceMins = null;
  let timeOfDayFactor = 1.0;
  let stdDevMins = Math.round(defaultServiceMinutes * 0.25 * 10) / 10;
  let cv = 0.25;
  let sampleSize = 0;
  let hourlySampleSize = 0;
  let isDataDriven = false;
  let evaluation = {
    status: 'INSUFFICIENT_HISTORICAL_DATA',
    modelType: 'Configured Service Baseline',
    totalSamples: 0,
    requiredForEvaluation: MIN_REGRESSION_EVAL_SAMPLES,
    maeMins: null,
    rmseMins: null,
  };

  try {
    if (businessId && serviceId) {
      const recentHistories = await ServiceHistory.find({
        business: businessId,
        service: serviceId,
        status: 'completed',
        serviceDurationMins: { $gt: 0, $lt: 180 },
      })
        .sort({ date: -1 })
        .limit(MAX_HISTORY_SAMPLES)
        .select('serviceDurationMins waitDurationMins hourOfDay dayOfWeek date')
        .lean();

      if (recentHistories && recentHistories.length >= 3) {
        sampleSize = recentHistories.length;
        const chronological = [...recentHistories].reverse();
        const durations = chronological.map((h) => h.serviceDurationMins);

        ewmaServiceMins = computeEwma(durations, EWMA_ALPHA) || defaultServiceMinutes;
        const spread = computeSpread(durations);
        stdDevMins = Math.round(spread.stdDev * 10) / 10;
        cv = spread.cv;

        // Time-of-day band ratio (+-1h) with Bayesian shrinkage
        const hourBand = new Set([
          (targetHour + 23) % 24,
          targetHour,
          (targetHour + 1) % 24,
        ]);
        const bandDurations = chronological
          .filter((h) => typeof h.hourOfDay === 'number' && hourBand.has(h.hourOfDay))
          .map((h) => h.serviceDurationMins);

        if (bandDurations.length >= 3 && spread.mean > 0) {
          hourlySampleSize = bandDurations.length;
          const bandMean = bandDurations.reduce((acc, v) => acc + v, 0) / bandDurations.length;
          const rawRatio = Math.min(1.5, Math.max(0.75, bandMean / spread.mean));
          const shrinkageWeight = bandDurations.length / (bandDurations.length + 5);
          timeOfDayFactor = Math.round((1.0 + shrinkageWeight * (rawRatio - 1.0)) * 100) / 100;
        }

        // Chronological Ridge Regression fit & evaluation when >= 12 historical records exist
        const evalRes = evaluateServiceDurationModel(chronological, defaultServiceMinutes);
        evaluation = {
          status: evalRes.status,
          modelType: evalRes.modelType,
          totalSamples: evalRes.totalSamples,
          requiredForEvaluation: evalRes.requiredForEvaluation,
          trainSamples: evalRes.trainSamples,
          testSamples: evalRes.testSamples,
          maeMins: evalRes.maeMins,
          rmseMins: evalRes.rmseMins,
          baselineMaeMins: evalRes.baselineMaeMins,
        };

        if (evalRes.status === 'EVALUATED' && evalRes.weights) {
          regressionServiceMins = predictWithWeights(
            evalRes.weights,
            buildFeatures(targetHour, targetDayOfWeek, spread.mean)
          );
        }

        const ewmaAdjusted = ewmaServiceMins * timeOfDayFactor;
        actualAvgMins =
          regressionServiceMins !== null
            ? Math.round((0.55 * regressionServiceMins + 0.45 * ewmaAdjusted) * 10) / 10
            : Math.round(ewmaAdjusted * 10) / 10;

        isDataDriven = true;
      }
    }
  } catch (err) {
    console.warn('[PredictionEngine] Using fallback default duration:', err.message);
  }

  let rawWaitTime = (peopleAhead * actualAvgMins) / safeCounters;

  if (partySize > 1) {
    rawWaitTime *= 1 + (partySize - 1) * 0.25;
  }

  const effectivePeak = hourlySampleSize >= 5 ? (peakMultiplier + 1.0) / 2 : peakMultiplier;
  rawWaitTime *= effectivePeak;

  if (isPriority) {
    rawWaitTime *= 0.65;
  }

  const estimatedMins = Math.max(1, Math.round(rawWaitTime));
  const baselineEstimate = Math.max(
    1,
    Math.round((peopleAhead * defaultServiceMinutes) / safeCounters)
  );
  const predictedQueueDelayMins = Math.max(0, estimatedMins - baselineEstimate);
  const expectedServiceStartTime = new Date(now.getTime() + estimatedMins * 60000).toISOString();

  const margin = Math.max(
    1,
    Math.round((Math.sqrt(peopleAhead) * stdDevMins) / safeCounters + estimatedMins * 0.12)
  );
  const minEstimatedMins = Math.max(1, estimatedMins - margin);
  const maxEstimatedMins = estimatedMins + margin;

  let confidenceScore;
  if (isDataDriven) {
    const sampleFactor = Math.min(1, sampleSize / 35);
    const consistencyFactor = Math.max(0.35, 1 - cv);
    confidenceScore = Math.round(
      Math.min(97, Math.max(68, 66 + sampleFactor * 20 + consistencyFactor * 12))
    );
  } else {
    confidenceScore = Math.round(
      Math.min(78, Math.max(55, 74 - peopleAhead * 0.9 + safeCounters * 1.5))
    );
  }

  let queueVelocity = 'Moderate';
  const minsPerPerson = estimatedMins / Math.max(1, peopleAhead);
  if (minsPerPerson < 3.5) {
    queueVelocity = 'Fast';
  } else if (minsPerPerson > 8.0) {
    queueVelocity = 'Slow';
  }

  let recommendation = '';
  if (estimatedMins > 25) {
    recommendation = `Optimal arrival: Arrive in ~${estimatedMins - 10} mins (expected range ${minEstimatedMins}-${maxEstimatedMins} mins).`;
  } else if (estimatedMins > 10) {
    recommendation = `Estimated window: Head toward the service area in ~${estimatedMins - 5} mins.`;
  } else {
    recommendation = 'Please remain inside or near the waiting area. Your turn is coming up shortly.';
  }

  const predictionMethod =
    regressionServiceMins !== null
      ? 'Ridge Regression + EWMA Time-of-Day Model'
      : isDataDriven
        ? hourlySampleSize >= 3
          ? 'EWMA + Empirical Time-of-Day Model'
          : 'EWMA Historical Service Model'
        : 'Configured Service Baseline (Insufficient History)';

  return {
    estimatedMins,
    minEstimatedMins,
    maxEstimatedMins,
    expectedServiceStartTime,
    predictedQueueDelayMins,
    confidenceScore,
    queueVelocity,
    recommendation,
    avgServiceTimeUsed: actualAvgMins,
    ewmaServiceMins,
    timeOfDayFactor,
    stdDevMins,
    predictionMethod,
    isDataDriven,
    sampleSize,
    hourlySampleSize,
    evaluation,
  };
}

/**
 * Per-service regression evaluation & EWMA summary from MongoDB ServiceHistory.
 */
export async function getPredictionModelSummary(businessId) {
  if (!businessId || !mongoose.Types.ObjectId.isValid(businessId)) {
    return null;
  }
  const bId = new mongoose.Types.ObjectId(businessId);
  const services = await Service.find({ business: bId })
    .select('name prefix averageServiceMinutes')
    .lean();

  const perServiceStats = await Promise.all(
    services.map(async (svc) => {
      const histories = await ServiceHistory.find({
        business: bId,
        service: svc._id,
        status: 'completed',
        serviceDurationMins: { $gt: 0, $lt: 180 },
      })
        .sort({ date: -1 })
        .limit(MAX_HISTORY_SAMPLES)
        .select('serviceDurationMins waitDurationMins hourOfDay dayOfWeek date')
        .lean();

      const chronological = [...histories].reverse();
      const durations = chronological.map((h) => h.serviceDurationMins);
      const ewmaMins = computeEwma(durations, EWMA_ALPHA);
      const spread = computeSpread(durations);
      const evalRes = evaluateServiceDurationModel(chronological, svc.averageServiceMinutes);
      const isDataDriven = durations.length >= 3;

      return {
        serviceId: svc._id,
        serviceName: svc.name,
        prefix: svc.prefix,
        configuredAvgMins: svc.averageServiceMinutes,
        ewmaServiceMins: ewmaMins ?? svc.averageServiceMinutes,
        meanServiceMins: durations.length ? Math.round(spread.mean * 10) / 10 : svc.averageServiceMinutes,
        stdDevMins: durations.length ? Math.round(spread.stdDev * 10) / 10 : 0,
        sampleSize: durations.length,
        isDataDriven,
        modelMode:
          evalRes.status === 'EVALUATED'
            ? 'Ridge Regression + EWMA'
            : isDataDriven
              ? 'EWMA + Time-of-Day'
              : 'Configured Baseline',
        evaluation: {
          status: evalRes.status,
          trainSamples: evalRes.trainSamples,
          testSamples: evalRes.testSamples,
          maeMins: evalRes.maeMins,
          rmseMins: evalRes.rmseMins,
          baselineMaeMins: evalRes.baselineMaeMins,
        },
      };
    })
  );

  const totalSamples = perServiceStats.reduce((sum, s) => sum + s.sampleSize, 0);
  const evaluatedServices = perServiceStats.filter((s) => s.evaluation.status === 'EVALUATED');
  const overallMaeMins = evaluatedServices.length
    ? Math.round(
        (evaluatedServices.reduce((sum, s) => sum + s.evaluation.maeMins, 0) / evaluatedServices.length) *
          100
      ) / 100
    : null;
  const overallRmseMins = evaluatedServices.length
    ? Math.round(
        (evaluatedServices.reduce((sum, s) => sum + s.evaluation.rmseMins, 0) / evaluatedServices.length) *
          100
      ) / 100
    : null;

  return {
    algorithm:
      'Chronological Ridge Multivariate Regression + EWMA (alpha=0.30) & Bayesian Time-of-Day Ratio',
    windowSize: MAX_HISTORY_SAMPLES,
    totalHistoricalSamples: totalSamples,
    dataDrivenServices: perServiceStats.filter((s) => s.isDataDriven).length,
    evaluatedServicesCount: evaluatedServices.length,
    totalServices: perServiceStats.length,
    overallMaeMins,
    overallRmseMins,
    services: perServiceStats,
    limitations: AI_MODEL_LIMITATIONS,
    generatedAt: new Date(),
  };
}

/**
 * AI Feature 2: Intelligent Queue Optimization (advisory only — requires authorized approval).
 */
export async function analyzeQueueOptimization(businessId) {
  if (!businessId || !mongoose.Types.ObjectId.isValid(businessId)) {
    return null;
  }
  const bId = new mongoose.Types.ObjectId(businessId);

  const [services, queues, counters, activeStaffCount, activeWaitingAgg] = await Promise.all([
    Service.find({ business: bId, isActive: true }).lean(),
    Queue.find({ business: bId, status: { $ne: 'closed' } }).populate('service', 'name prefix averageServiceMinutes').lean(),
    Counter.find({ office: bId }).populate('assignedService', 'name').lean(),
    Staff.countDocuments({ office: bId, status: 'ACTIVE' }),
    Token.aggregate([
      { $match: { business: bId, status: { $in: ['waiting', 'calling', 'serving'] } } },
      {
        $group: {
          _id: '$service',
          waiting: { $sum: { $cond: [{ $in: ['$status', ['waiting', 'calling']] }, 1, 0] } },
          serving: { $sum: { $cond: [{ $eq: ['$status', 'serving'] }, 1, 0] } },
          maxWaitEst: { $max: '$estimatedWaitMinutes' },
        },
      },
    ]),
  ]);

  const loadMap = new Map(activeWaitingAgg.map((x) => [String(x._id), x]));
  const openCounters = counters.filter((c) => c.status === 'OPEN' || c.status === 'BUSY');
  const pausedOrClosedCounters = counters.filter((c) => c.status === 'PAUSED' || c.status === 'CLOSED');
  const utilizationPct = counters.length
    ? Math.round((openCounters.length / counters.length) * 100)
    : 0;

  const serviceLoads = services.map((svc) => {
    const load = loadMap.get(String(svc._id)) || { waiting: 0, serving: 0, maxWaitEst: 0 };
    const svcCounters = counters.filter(
      (c) => String(c.assignedService?._id || c.assignedService) === String(svc._id)
    );
    const svcOpenCounters = svcCounters.filter((c) => c.status === 'OPEN' || c.status === 'BUSY').length;
    const queue = queues.find((q) => String(q.service?._id || q.service) === String(svc._id));
    const effectiveCounters = Math.max(svcOpenCounters, queue?.activeCounters || 0);
    return {
      serviceId: svc._id,
      serviceName: svc.name,
      prefix: svc.prefix,
      waitingCount: load.waiting,
      servingCount: load.serving,
      maxEstWaitMins: load.maxWaitEst || 0,
      openCounters: effectiveCounters,
      avgServiceMinutes: svc.averageServiceMinutes || 10,
      loadPerCounter: effectiveCounters > 0 ? Math.round((load.waiting / effectiveCounters) * 10) / 10 : load.waiting,
    };
  });

  const avgWaitingAcrossDepts = serviceLoads.length
    ? serviceLoads.reduce((s, d) => s + d.waitingCount, 0) / serviceLoads.length
    : 0;

  const recommendations = [];

  for (const dept of serviceLoads) {
    if (dept.waitingCount >= 4 && dept.openCounters <= 1 && pausedOrClosedCounters.length > 0) {
      recommendations.push({
        id: `open-counter-${dept.serviceId}`,
        category: 'OPEN_COUNTER',
        severity: dept.waitingCount >= 8 ? 'HIGH' : 'MEDIUM',
        title: `Open an additional counter for ${dept.serviceName}`,
        detail: `${dept.waitingCount} customers waiting on ${dept.openCounters} active counter(s), while ${pausedOrClosedCounters.length} counter(s) are currently paused/closed.`,
        recommendedAction: `Assign available staff to activate ${pausedOrClosedCounters[0].name || pausedOrClosedCounters[0].counterNumber} for ${dept.serviceName}.`,
        requiresAdminApproval: true,
      });
    }

    if (dept.waitingCount >= 5 && (avgWaitingAcrossDepts === 0 || dept.waitingCount >= avgWaitingAcrossDepts * 1.5)) {
      recommendations.push({
        id: `overloaded-${dept.serviceId}`,
        category: 'OVERLOADED_DEPARTMENT',
        severity: dept.maxEstWaitMins >= 30 ? 'HIGH' : 'MEDIUM',
        title: `High queue concentration in ${dept.serviceName}`,
        detail: `${dept.waitingCount} active waiting tokens (~${dept.maxEstWaitMins} mins max wait) exceeds office department average.`,
        recommendedAction: 'Consider redistributing cross-trained staff from lower-demand desks.',
        requiresAdminApproval: true,
      });
    }

    if (dept.maxEstWaitMins >= 25 && dept.waitingCount >= 2) {
      recommendations.push({
        id: `long-wait-${dept.serviceId}`,
        category: 'LONG_QUEUE_WAIT',
        severity: 'MEDIUM',
        title: `Elevated wait duration forecast in ${dept.serviceName}`,
        detail: `Top predicted wait reaches ~${dept.maxEstWaitMins} minutes (${dept.loadPerCounter} waiting per open counter).`,
        recommendedAction: 'Monitor service pace or temporarily prioritize elderly/urgent cases via priority review.',
        requiresAdminApproval: true,
      });
    }
  }

  const idleDepts = serviceLoads.filter((d) => d.waitingCount === 0 && d.openCounters > 0);
  const busyDepts = serviceLoads.filter((d) => d.waitingCount >= 4);
  if (idleDepts.length > 0 && busyDepts.length > 0) {
    recommendations.push({
      id: `redistribute-${busyDepts[0].serviceId}`,
      category: 'WORKLOAD_REDISTRIBUTION',
      severity: 'LOW',
      title: `Workload redistribution opportunity: ${idleDepts[0].serviceName} -> ${busyDepts[0].serviceName}`,
      detail: `${idleDepts[0].serviceName} has ${idleDepts[0].openCounters} open counter(s) with 0 waiting, while ${busyDepts[0].serviceName} has ${busyDepts[0].waitingCount} waiting.`,
      recommendedAction: `Ask supervisor to temporarily reassign 1 staff member from ${idleDepts[0].serviceName} to ${busyDepts[0].serviceName}.`,
      requiresAdminApproval: true,
    });
  }

  return {
    counterUtilizationPct: utilizationPct,
    openCountersCount: openCounters.length,
    totalCountersCount: counters.length,
    pausedOrClosedCountersCount: pausedOrClosedCounters.length,
    activeStaffCount,
    departmentLoads: serviceLoads,
    recommendations,
    generatedAt: new Date(),
  };
}

/**
 * AI Feature 3: Peak-Hour & Day-of-Week Demand Forecasting from real MongoDB history & bookings.
 */
export async function forecastPeakDemand(businessId) {
  if (!businessId || !mongoose.Types.ObjectId.isValid(businessId)) {
    return null;
  }
  const bId = new mongoose.Types.ObjectId(businessId);

  const [historyHourly, historyDaily, historyByService, liveHourlyTokens] = await Promise.all([
    ServiceHistory.aggregate([
      { $match: { business: bId } },
      {
        $group: {
          _id: '$hourOfDay',
          count: { $sum: 1 },
          avgWait: { $avg: '$waitDurationMins' },
        },
      },
      { $sort: { count: -1 } },
    ]),
    ServiceHistory.aggregate([
      { $match: { business: bId } },
      { $group: { _id: '$dayOfWeek', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    ServiceHistory.aggregate([
      { $match: { business: bId } },
      { $group: { _id: '$service', count: { $sum: 1 }, avgWait: { $avg: '$waitDurationMins' } } },
      { $sort: { count: -1 } },
    ]),
    Token.aggregate([
      { $match: { business: bId } },
      { $group: { _id: { $hour: '$joinedAt' }, count: { $sum: 1 } } },
    ]),
  ]);

  const hourTotals = new Map();
  historyHourly.forEach((h) => {
    if (typeof h._id === 'number') {
      hourTotals.set(h._id, { count: h.count, avgWait: Math.round(h.avgWait || 0) });
    }
  });
  liveHourlyTokens.forEach((t) => {
    if (typeof t._id === 'number') {
      const prev = hourTotals.get(t._id) || { count: 0, avgWait: 0 };
      hourTotals.set(t._id, { count: prev.count + t.count, avgWait: prev.avgWait });
    }
  });

  const formatHour = (h) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const rankedHours = Array.from(hourTotals.entries())
    .map(([hour, info]) => ({
      hour,
      label: formatHour(hour),
      volume: info.count,
      avgWaitMins: info.avgWait,
    }))
    .sort((a, b) => b.volume - a.volume);

  const rankedDays = historyDaily
    .filter((d) => typeof d._id === 'number' && d._id >= 0 && d._id <= 6)
    .map((d) => ({
      dayOfWeek: d._id,
      dayName: dayNames[d._id],
      volume: d.count,
    }));

  const services = await Service.find({ business: bId }).select('name prefix').lean();
  const serviceNameMap = new Map(services.map((s) => [String(s._id), s.name]));
  const totalDeptRecords = historyByService.reduce((acc, s) => acc + s.count, 0);

  const departmentDemand = historyByService.map((d) => ({
    serviceId: d._id,
    serviceName: serviceNameMap.get(String(d._id)) || 'Department',
    totalRecords: d.count,
    demandSharePct: totalDeptRecords ? Math.round((d.count / totalDeptRecords) * 100) : 0,
    avgWaitMins: Math.round(d.avgWait || 0),
  }));

  const totalVolume = rankedHours.reduce((s, h) => s + h.volume, 0);
  const currentHour = new Date().getHours();
  const currentSlot = rankedHours.find((h) => h.hour === currentHour);
  const avgHourlyVol = rankedHours.length ? totalVolume / rankedHours.length : 0;

  let congestionOutlook = 'LOW';
  if (totalVolume < 5) {
    congestionOutlook = 'INSUFFICIENT_DATA';
  } else if (currentSlot && currentSlot.volume >= avgHourlyVol * 1.35) {
    congestionOutlook = 'HIGH';
  } else if (currentSlot && currentSlot.volume >= avgHourlyVol * 0.9) {
    congestionOutlook = 'MODERATE';
  }

  return {
    hasSufficientData: totalVolume >= 5,
    totalObservedRecords: totalVolume,
    busiestHours: rankedHours.slice(0, 3),
    busiestDays: rankedDays.slice(0, 3),
    departmentDemand,
    congestionOutlook,
    generatedAt: new Date(),
  };
}

/**
 * AI Feature 4: Statistical & Operational Queue Anomaly Detection.
 */
export async function detectQueueAnomalies(businessId) {
  if (!businessId || !mongoose.Types.ObjectId.isValid(businessId)) {
    return null;
  }
  const bId = new mongoose.Types.ObjectId(businessId);
  const now = Date.now();

  const [histories, activeTokens, counters, services] = await Promise.all([
    ServiceHistory.find({ business: bId, status: 'completed', serviceDurationMins: { $gt: 0, $lt: 180 } })
      .sort({ date: -1 })
      .limit(100)
      .select('service serviceDurationMins waitDurationMins tokenNumber date')
      .lean(),
    Token.find({ business: bId, status: { $in: ['waiting', 'calling', 'serving'] } })
      .populate('service', 'name averageServiceMinutes')
      .lean(),
    Counter.find({ office: bId }).populate('assignedService', 'name').lean(),
    Service.find({ business: bId, isActive: true }).select('name averageServiceMinutes').lean(),
  ]);

  const durations = histories.map((h) => h.serviceDurationMins);
  const spread = computeSpread(durations);
  const zThreshold = durations.length >= 5 ? spread.mean + 2 * Math.max(2, spread.stdDev) : 35;

  const anomalies = [];

  // 1. Unusually long currently serving tokens (Z-score / baseline outlier)
  for (const tok of activeTokens) {
    if (tok.status === 'serving' && tok.serviceStartedAt) {
      const elapsedMins = Math.round((now - new Date(tok.serviceStartedAt).getTime()) / 60000);
      const svcDefault = tok.service?.averageServiceMinutes || 10;
      const limit = Math.max(svcDefault * 2.5, zThreshold);
      if (elapsedMins > limit) {
        anomalies.push({
          id: `long-serving-${tok._id}`,
          type: 'LONG_SERVICE_DURATION',
          severity: 'HIGH',
          tokenNumber: tok.tokenNumber,
          department: tok.service?.name || 'Service',
          title: `Long active service duration on Token ${tok.tokenNumber}`,
          detail: `Token has been serving for ${elapsedMins} mins (threshold ${Math.round(limit)} mins based on historical mean ${Math.round(spread.mean || svcDefault)}m).`,
        });
      }
    }

    // 2. Unexpected waiting-time increase for waiting customers
    if ((tok.status === 'waiting' || tok.status === 'calling') && tok.joinedAt) {
      const waitingElapsed = Math.round((now - new Date(tok.joinedAt).getTime()) / 60000);
      const svcDefault = tok.service?.averageServiceMinutes || 10;
      if (waitingElapsed > Math.max(30, svcDefault * 3)) {
        anomalies.push({
          id: `long-wait-${tok._id}`,
          type: 'EXCESSIVE_WAIT_TIME',
          severity: 'HIGH',
          tokenNumber: tok.tokenNumber,
          department: tok.service?.name || 'Service',
          title: `Unexpected wait delay on Token ${tok.tokenNumber}`,
          detail: `Customer has already waited ${waitingElapsed} minutes in ${tok.service?.name || 'queue'}.`,
        });
      }
    }
  }

  // 3. Inactive counters when patients/customers are waiting
  for (const svc of services) {
    const waitingForSvc = activeTokens.filter(
      (t) =>
        String(t.service?._id || t.service) === String(svc._id) &&
        (t.status === 'waiting' || t.status === 'calling')
    );
    if (waitingForSvc.length > 0 && counters.length > 0) {
      const svcCounters = counters.filter(
        (c) => String(c.assignedService?._id || c.assignedService) === String(svc._id)
      );
      const openForSvc = svcCounters.filter((c) => c.status === 'OPEN' || c.status === 'BUSY');
      const totalOpenOffice = counters.filter((c) => c.status === 'OPEN' || c.status === 'BUSY');
      if ((svcCounters.length > 0 && openForSvc.length === 0) || totalOpenOffice.length === 0) {
        anomalies.push({
          id: `inactive-counters-${svc._id}`,
          type: 'INACTIVE_COUNTERS_WITH_QUEUE',
          severity: 'HIGH',
          department: svc.name,
          title: `Waiting queue detected with no active counter (${svc.name})`,
          detail: `${waitingForSvc.length} waiting token(s) in ${svc.name} while assigned counters are paused or closed.`,
        });
      }
    }
  }

  // 4. Sudden queue congestion spike
  if (activeTokens.filter((t) => t.status === 'waiting').length >= 12) {
    anomalies.push({
      id: 'office-congestion-spike',
      type: 'QUEUE_CONGESTION_SPIKE',
      severity: 'MEDIUM',
      department: 'All Departments',
      title: 'Office-wide queue congestion detected',
      detail: `${activeTokens.filter((t) => t.status === 'waiting').length} customers are simultaneously waiting across queues.`,
    });
  }

  return {
    detectionMethod:
      'Statistical Z-Score Outlier Detection (|z| >= 2.0 on historical ServiceHistory durations) + Operational Counter/Wait Thresholds',
    baselineMeanMins: Math.round((spread.mean || 0) * 10) / 10,
    baselineStdDevMins: Math.round((spread.stdDev || 0) * 10) / 10,
    anomalyCount: anomalies.length,
    anomalies,
    generatedAt: new Date(),
  };
}

/**
 * Unified QueueLess AI Queue Intelligence Bundle
 */
export async function getQueueIntelligence(businessId) {
  const [predictionModel, optimization, peakForecast, anomalies] = await Promise.all([
    getPredictionModelSummary(businessId),
    analyzeQueueOptimization(businessId),
    forecastPeakDemand(businessId),
    detectQueueAnomalies(businessId),
  ]);

  if (!predictionModel) return null;

  return {
    predictionModel,
    optimization,
    peakForecast,
    anomalies,
    generatedAt: new Date(),
  };
}
