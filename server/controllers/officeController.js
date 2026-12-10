import crypto from 'crypto';
import mongoose from 'mongoose';
import Business from '../models/Business.js';
import Service from '../models/Service.js';
import Queue from '../models/Queue.js';
import Token from '../models/Token.js';
import User from '../models/User.js';
import Staff from '../models/Staff.js';
import Counter from '../models/Counter.js';
import ServiceHistory from '../models/ServiceHistory.js';
import Feedback from '../models/Feedback.js';
import AuditLog from '../models/AuditLog.js';
import EmailLog from '../models/EmailLog.js';
import Otp from '../models/Otp.js';
import {
  verifySmtpConnection,
  getSmtpConfig,
  sendAccountInviteEmail,
  triggerAccountInviteEmail,
} from '../services/emailService.js';
import { getQueueIntelligence } from '../services/predictionService.js';
import {
  bookToken,
  callNextToken,
  callSpecificToken,
  recallToken,
  updateTokenStatus,
  reviewPriorityToken,
} from '../services/queueService.js';
import { recordAuditLog } from '../services/auditService.js';
import { broadcastBusinessUpdate } from '../services/socketService.js';
import { normalizeRole, isStaffTier, getRoleTier, ROLES } from '../utils/roles.js';

async function createPasswordSetupToken(user) {
  const rawToken = crypto.randomBytes(24).toString('hex');
  user.resetPasswordToken = crypto.createHash('sha256').update(rawToken).digest('hex');
  user.resetPasswordExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await user.save();
  return rawToken;
}

async function dispatchInviteEmail(params) {
  if (process.env.NODE_ENV === 'test') {
    return sendAccountInviteEmail({ ...params, retryDelaysMs: [] });
  }
  triggerAccountInviteEmail(params);
  return { queued: true };
}

/**
 * Helper to resolve effective office ObjectId for office-scoped endpoints.
 * Ensures non-SUPER_ADMIN users are strictly locked to their assigned office.
 */
async function getEffectiveOfficeId(req) {
  if (req.scopedOfficeId) {
    return new mongoose.Types.ObjectId(req.scopedOfficeId);
  }
  const role = normalizeRole(req.user.role);
  if (role === ROLES.SUPER_ADMIN) {
    const firstOffice = await Business.findOne({}).sort({ createdAt: 1 }).select('_id').lean();
    return firstOffice ? firstOffice._id : null;
  }
  return null;
}

/**
 * Helper to assert that a token/service/staff/counter belongs to the user's scoped office.
 */
function assertBelongsToOffice(entityOfficeId, scopedOfficeId, role) {
  if (normalizeRole(role) === ROLES.SUPER_ADMIN && !scopedOfficeId) return true;
  if (!entityOfficeId || !scopedOfficeId) return false;
  return entityOfficeId.toString() === scopedOfficeId.toString();
}

async function getStaffDepartmentContext(user, role) {
  const staffProfile = await Staff.findOne({ user: user._id }).lean();
  if (!isStaffTier(role)) {
    return { staffProfile, allowedServiceIds: null };
  }
  const assigned = (staffProfile?.assignedServices || []).map((id) => id.toString());
  return {
    staffProfile,
    allowedServiceIds: assigned.length > 0 ? assigned : null,
  };
}

/**
 * Syncs Queue.activeCounters with OPEN Counter documents for an office
 */
async function syncOfficeCounterCounts(officeId) {
  const [openCount, totalCount] = await Promise.all([
    Counter.countDocuments({ office: officeId, status: 'OPEN' }),
    Counter.countDocuments({ office: officeId }),
  ]);

  await Business.findByIdAndUpdate(officeId, {
    numberOfCounters: Math.max(1, totalCount || 1),
  });

  await Queue.updateMany(
    { business: officeId },
    {
      activeCounters: Math.max(1, openCount || 1),
      totalCounters: Math.max(1, totalCount || 1),
    }
  );
}

/**
 * GET /api/office/me
 * Returns current office user profile, staff record, assigned office, and accessible offices.
 */
export async function getOfficeProfile(req, res, next) {
  try {
    const role = normalizeRole(req.user.role);
    const staffProfile = await Staff.findOne({ user: req.user._id })
      .populate('assignedServices', 'name prefix')
      .lean();

    let accessibleOffices = [];
    if (role === ROLES.SUPER_ADMIN) {
      accessibleOffices = await Business.find({})
        .select('name officeCode category city address status isActive numberOfCounters operatingHours')
        .sort({ name: 1 })
        .lean();
    } else if (req.user.assignedOffice) {
      const office = await Business.findById(req.user.assignedOffice._id || req.user.assignedOffice)
        .select('name officeCode category city address status isActive numberOfCounters operatingHours')
        .lean();
      if (office) accessibleOffices = [office];
    }

    res.status(200).json({
      success: true,
      data: {
        user: req.user.toJSON ? req.user.toJSON() : req.user,
        normalizedRole: role,
        staffProfile,
        accessibleOffices,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/dashboard
 * Returns real MongoDB statistics and chart data for the selected/assigned office.
 */
export async function getOfficeDashboard(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) {
      return res.status(404).json({
        success: false,
        message: 'No office found.',
      });
    }

    const office = await Business.findById(officeId)
      .populate('officeAdmin', 'name email phone')
      .lean();
    if (!office) {
      return res.status(404).json({
        success: false,
        message: 'Office not found.',
      });
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const sevenDaysAgo = new Date(startOfToday);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      todayStatusAgg,
      activeStatusAgg,
      historyWaitAgg,
      todayHistoryWaitAgg,
      hourlyTokenAgg,
      dailyTrafficAgg,
      servicesList,
      servicePerfAgg,
      openCountersCount,
      totalCountersCount,
      staffCount,
      queuesList,
      feedbackAgg,
      recentTokens,
    ] = await Promise.all([
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: startOfToday } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Token.aggregate([
        { $match: { business: officeId, status: { $in: ['waiting', 'calling', 'serving'] } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      ServiceHistory.aggregate([
        { $match: { business: officeId, status: 'completed' } },
        {
          $group: {
            _id: null,
            avgWaitMins: { $avg: '$waitDurationMins' },
            avgServiceMins: { $avg: '$serviceDurationMins' },
            totalServed: { $sum: 1 },
          },
        },
      ]),
      ServiceHistory.aggregate([
        { $match: { business: officeId, status: 'completed', date: { $gte: startOfToday } } },
        {
          $group: {
            _id: null,
            avgWaitMins: { $avg: '$waitDurationMins' },
            avgServiceMins: { $avg: '$serviceDurationMins' },
          },
        },
      ]),
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: sevenDaysAgo } } },
        {
          $group: {
            _id: { $hour: '$joinedAt' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: sevenDaysAgo } } },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$joinedAt' },
            },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Service.find({ business: officeId }).lean(),
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: sevenDaysAgo } } },
        {
          $group: {
            _id: '$service',
            total: { $sum: 1 },
            waiting: { $sum: { $cond: [{ $in: ['$status', ['waiting', 'calling']] }, 1, 0] } },
            serving: { $sum: { $cond: [{ $eq: ['$status', 'serving'] }, 1, 0] } },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            avgEstimatedWait: { $avg: '$estimatedWaitMinutes' },
          },
        },
      ]),
      Counter.countDocuments({ office: officeId, status: 'OPEN' }),
      Counter.countDocuments({ office: officeId }),
      Staff.countDocuments({ office: officeId, status: { $ne: 'INACTIVE' } }),
      Queue.find({ business: officeId }).lean(),
      Feedback.aggregate([
        { $match: { office: officeId } },
        { $group: { _id: null, avgRating: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]),
      Token.find({ business: officeId, status: { $in: ['waiting', 'calling', 'serving'] } })
        .sort({ joinedAt: 1 })
        .limit(8)
        .populate('service', 'name prefix')
        .lean(),
    ]);

    const todayMap = {};
    let totalTokensToday = 0;
    todayStatusAgg.forEach((s) => {
      todayMap[s._id] = s.count;
      totalTokensToday += s.count;
    });

    const activeMap = {};
    activeStatusAgg.forEach((s) => {
      activeMap[s._id] = s.count;
    });

    const currentlyWaiting = (activeMap.waiting || 0) + (activeMap.calling || 0);
    const currentlyCalled = activeMap.calling || 0;
    const currentlyServing = activeMap.serving || 0;
    const completedTokensToday = todayMap.completed || 0;
    const skippedTokensToday = todayMap.skipped || 0;
    const cancelledTokensToday = todayMap.cancelled || 0;

    // Average wait time from real ServiceHistory (today first, fallback to overall office history, then active tokens)
    let averageWaitingTime = 0;
    let averageServiceTime = 0;
    if (todayHistoryWaitAgg[0]?.avgWaitMins != null) {
      averageWaitingTime = Math.round(todayHistoryWaitAgg[0].avgWaitMins);
      averageServiceTime = Math.round(todayHistoryWaitAgg[0].avgServiceMins || 0);
    } else if (historyWaitAgg[0]?.avgWaitMins != null) {
      averageWaitingTime = Math.round(historyWaitAgg[0].avgWaitMins);
      averageServiceTime = Math.round(historyWaitAgg[0].avgServiceMins || 0);
    }

    // Active counters: prefer Counter collection; fallback to Queues
    const queueActiveCounters = queuesList.reduce((sum, q) => sum + (q.activeCounters || 0), 0);
    const activeCounters = totalCountersCount > 0 ? openCountersCount : queueActiveCounters;
    const totalCounters = totalCountersCount > 0 ? totalCountersCount : (office.numberOfCounters || 1);

    // Peak queue hours: combine Token hourly aggregation & ServiceHistory hourly aggregation
    const historyHourlyAgg = await ServiceHistory.aggregate([
      { $match: { business: officeId } },
      { $group: { _id: '$hourOfDay', count: { $sum: 1 } } },
    ]);

    const hourCounts = {};
    for (let h = 8; h <= 20; h++) hourCounts[h] = 0;
    historyHourlyAgg.forEach((item) => {
      if (item._id !== null && item._id !== undefined) {
        hourCounts[item._id] = (hourCounts[item._id] || 0) + item.count;
      }
    });
    hourlyTokenAgg.forEach((item) => {
      if (item._id !== null && item._id !== undefined) {
        hourCounts[item._id] = (hourCounts[item._id] || 0) + item.count;
      }
    });

    const formatHourLabel = (h) => {
      if (h === 0) return '12 AM';
      if (h < 12) return `${h} AM`;
      if (h === 12) return '12 PM';
      return `${h - 12} PM`;
    };

    const hourlyTraffic = Object.keys(hourCounts)
      .map(Number)
      .sort((a, b) => a - b)
      .filter((h) => h >= 8 && h <= 20)
      .map((h) => ({
        hour: h,
        label: formatHourLabel(h),
        count: hourCounts[h] || 0,
      }));

    const sortedPeak = [...hourlyTraffic].sort((a, b) => b.count - a.count);
    const peakHourSlot = sortedPeak[0] && sortedPeak[0].count > 0 ? sortedPeak[0] : null;
    const peakQueueHours = peakHourSlot
      ? `${peakHourSlot.label} (${peakHourSlot.count} tokens)`
      : (office.peakHours?.[0] || 'No traffic recorded yet');

    // Build 7-day daily traffic series with real zeroes for days without tokens
    const dailyMap = {};
    dailyTrafficAgg.forEach((d) => {
      dailyMap[d._id] = d;
    });
    const dailyTokenTraffic = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(startOfToday);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const row = dailyMap[key] || { total: 0, completed: 0, skipped: 0, cancelled: 0 };
      dailyTokenTraffic.push({
        date: key,
        label: dayLabel,
        total: row.total,
        completed: row.completed,
        skipped: row.skipped,
        cancelled: row.cancelled,
      });
    }

    // Service performance breakdown
    const perfMap = {};
    servicePerfAgg.forEach((item) => {
      if (item._id) perfMap[item._id.toString()] = item;
    });
    const servicePerformance = servicesList.map((svc) => {
      const p = perfMap[svc._id.toString()] || {};
      return {
        serviceId: svc._id,
        name: svc.name,
        prefix: svc.prefix,
        isActive: svc.isActive,
        avgServiceMinutes: svc.averageServiceMinutes,
        totalTokens: p.total || 0,
        waiting: p.waiting || 0,
        serving: p.serving || 0,
        completed: p.completed || 0,
        skipped: p.skipped || 0,
        avgWaitMinutes: Math.round(p.avgEstimatedWait || 0),
      };
    });

    res.status(200).json({
      success: true,
      data: {
        office,
        stats: {
          totalTokensToday,
          currentlyWaiting,
          currentlyCalled,
          currentlyServing,
          completedTokens: completedTokensToday,
          skippedTokens: skippedTokensToday,
          cancelledTokens: cancelledTokensToday,
          averageWaitingTime,
          averageServiceTime,
          activeCounters,
          totalCounters,
          totalStaff: staffCount,
          totalDepartments: servicesList.length,
          peakQueueHours,
          totalServedAllTime: historyWaitAgg[0]?.totalServed || 0,
          avgRating: feedbackAgg[0]?.avgRating ? Number(feedbackAgg[0].avgRating.toFixed(1)) : null,
          feedbackCount: feedbackAgg[0]?.count || 0,
        },
        dailyTokenTraffic,
        hourlyTraffic,
        servicePerformance,
        activeQueuePreview: recentTokens,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/queue
 * Live queue table & summary for the office
 */
export async function getOfficeQueue(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) {
      return res.status(404).json({ success: false, message: 'No office found.' });
    }

    const { status, serviceId, queueId, search, scope = 'active' } = req.query;
    const filter = { business: officeId };

    const role = normalizeRole(req.user.role);
    const { staffProfile, allowedServiceIds } = await getStaffDepartmentContext(req.user, role);

    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      if (allowedServiceIds && !allowedServiceIds.includes(String(serviceId))) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: you are not assigned to this department.',
        });
      }
      filter.service = new mongoose.Types.ObjectId(serviceId);
    } else if (allowedServiceIds) {
      filter.service = {
        $in: allowedServiceIds.map((id) => new mongoose.Types.ObjectId(id)),
      };
    }

    if (queueId && mongoose.Types.ObjectId.isValid(queueId)) {
      filter.queue = new mongoose.Types.ObjectId(queueId);
    }

    const statusNormMap = {
      WAITING: 'waiting',
      CALLED: 'calling',
      CALLING: 'calling',
      SERVING: 'serving',
      COMPLETED: 'completed',
      SKIPPED: 'skipped',
      CANCELLED: 'cancelled',
    };

    if (status && status !== 'ALL') {
      const mapped = statusNormMap[status.toUpperCase()] || status.toLowerCase();
      filter.status = mapped;
    } else if (scope === 'active') {
      // Active queue + today's processed tokens
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      filter.$or = [
        { status: { $in: ['waiting', 'calling', 'serving'] } },
        { joinedAt: { $gte: startOfToday } },
      ];
    }

    if (search && search.trim()) {
      const q = search.trim();
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { tokenNumber: { $regex: q, $options: 'i' } },
          { customerName: { $regex: q, $options: 'i' } },
          { phone: { $regex: q, $options: 'i' } },
        ],
      });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [tokens, queues, services, counters, deptCountsAgg] = await Promise.all([
      Token.find(filter)
        .populate('service', 'name prefix averageServiceMinutes')
        .populate('queue', 'name activeCounters status')
        .populate('user', 'name email phone')
        .populate('assignedStaff', 'name email role')
        .sort({ joinedAt: 1 })
        .limit(200)
        .lean(),
      Queue.find({ business: officeId }).populate('service', 'name prefix').lean(),
      Service.find({ business: officeId }).sort({ name: 1 }).lean(),
      Counter.find({ office: officeId })
        .populate('assignedStaff', 'name email specialization isDoctor status')
        .populate('assignedService', 'name prefix')
        .populate('currentToken', 'tokenNumber customerName status')
        .sort({ counterNumber: 1 })
        .lean(),
      Token.aggregate([
        {
          $match: {
            business: officeId,
            $or: [
              { status: { $in: ['waiting', 'calling', 'serving'] } },
              { joinedAt: { $gte: startOfToday } },
            ],
          },
        },
        {
          $group: {
            _id: '$service',
            waiting: { $sum: { $cond: [{ $eq: ['$status', 'waiting'] }, 1, 0] } },
            calling: { $sum: { $cond: [{ $eq: ['$status', 'calling'] }, 1, 0] } },
            serving: { $sum: { $cond: [{ $eq: ['$status', 'serving'] }, 1, 0] } },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const deptCountMap = Object.fromEntries(deptCountsAgg.map((d) => [String(d._id), d]));
    const visibleServices = allowedServiceIds
      ? services.filter((s) => allowedServiceIds.includes(String(s._id)))
      : services;

    const departmentStats = visibleServices.map((svc) => {
      const q = queues.find((item) => String(item.service?._id || item.service) === String(svc._id));
      const counts = deptCountMap[String(svc._id)] || {};
      return {
        serviceId: svc._id,
        name: svc.name,
        prefix: svc.prefix,
        queueId: q?._id || null,
        waiting: counts.waiting || 0,
        calling: counts.calling || 0,
        serving: counts.serving || 0,
        completed: counts.completed || 0,
      };
    });

    res.status(200).json({
      success: true,
      data: {
        tokens,
        queues,
        services: visibleServices,
        allServicesCount: services.length,
        departmentStats,
        counters,
        myCounter: staffProfile?.assignedCounter || req.user.assignedCounter || '',
        assignedDepartmentIds: allowedServiceIds,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/queue/call-next
 * Calls the next waiting token in a queue (or office-wide if queueId omitted)
 */
export async function officeCallNext(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { queueId, serviceId, counterId, counterName, doctorName } = req.body;
    const { staffProfile, allowedServiceIds } = await getStaffDepartmentContext(req.user, req.user.role);

    let targetQueueId = queueId;

    if (targetQueueId && mongoose.Types.ObjectId.isValid(targetQueueId)) {
      const queue = await Queue.findById(targetQueueId).lean();
      if (!queue || !assertBelongsToOffice(queue.business, officeId, req.user.role)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Queue does not belong to your office.',
        });
      }
      if (allowedServiceIds && !allowedServiceIds.includes(String(queue.service))) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: You are not assigned to this department queue.',
        });
      }
    } else {
      // Find queue by serviceId or earliest waiting token in this office (and staff's allowed departments)
      const tokenFilter = { business: officeId, status: 'waiting' };
      if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
        if (allowedServiceIds && !allowedServiceIds.includes(String(serviceId))) {
          return res.status(403).json({
            success: false,
            message: 'Access denied: You are not assigned to this department.',
          });
        }
        tokenFilter.service = new mongoose.Types.ObjectId(serviceId);
      } else if (allowedServiceIds) {
        tokenFilter.service = { $in: allowedServiceIds.map((id) => new mongoose.Types.ObjectId(id)) };
      }
      const nextWaiting = await Token.findOne(tokenFilter).sort({ isPriority: -1, joinedAt: 1 }).lean();
      if (!nextWaiting) {
        return res.status(404).json({
          success: false,
          message: 'No waiting tokens found in the selected queue.',
        });
      }
      targetQueueId = nextWaiting.queue;
    }

    const token = await callNextToken(targetQueueId, {
      counterName: counterName || staffProfile?.assignedCounter || req.user.assignedCounter || '',
      counterId: counterId || staffProfile?.assignedCounterId || null,
      staffUser: req.user,
      doctorName: doctorName || (staffProfile?.isDoctor ? staffProfile.name : ''),
    });

    res.status(200).json({
      success: true,
      message: `Token ${token.tokenNumber} called successfully.`,
      data: token,
    });
  } catch (error) {
    if (error.message === 'No waiting tokens in queue') {
      return res.status(404).json({ success: false, message: error.message });
    }
    next(error);
  }
}

/**
 * POST /api/office/tokens/:tokenId/call
 * Calls a specific waiting token directly
 */
export async function officeCallSpecificToken(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { tokenId } = req.params;
    const { counterName, counterId, doctorName } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(tokenId)) {
      return res.status(400).json({ success: false, message: 'Invalid token ID.' });
    }

    const existing = await Token.findById(tokenId).lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Token not found.' });
    }
    if (!assertBelongsToOffice(existing.business, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied: Token belongs to another office.' });
    }

    const { staffProfile, allowedServiceIds } = await getStaffDepartmentContext(req.user, req.user.role);
    if (allowedServiceIds && !allowedServiceIds.includes(String(existing.service))) {
      return res.status(403).json({ success: false, message: 'Access denied: Token belongs to another department.' });
    }

    const called = await callSpecificToken(tokenId, {
      counterName: counterName || staffProfile?.assignedCounter || req.user.assignedCounter || '',
      counterId: counterId || staffProfile?.assignedCounterId || null,
      staffUser: req.user,
      doctorName: doctorName || (staffProfile?.isDoctor ? staffProfile.name : ''),
    });

    res.status(200).json({
      success: true,
      message: `Token ${called.tokenNumber} called successfully.`,
      data: called,
    });
  } catch (error) {
    if (error.message.includes('Cannot call token') || error.message.includes('already')) {
      return res.status(400).json({ success: false, message: error.message });
    }
    next(error);
  }
}

/**
 * Helper for office token actions (recall, serve, complete, skip, cancel, requeue)
 */
async function performOfficeTokenAction(req, res, next, targetStatusOrAction) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { tokenId } = req.params;
    const { counterName, counterId, notes } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(tokenId)) {
      return res.status(400).json({ success: false, message: 'Invalid token ID.' });
    }

    const existing = await Token.findById(tokenId).lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Token not found.' });
    }

    if (!assertBelongsToOffice(existing.business, officeId, req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Token belongs to another office.',
      });
    }

    const { allowedServiceIds } = await getStaffDepartmentContext(req.user, req.user.role);
    if (allowedServiceIds && !allowedServiceIds.includes(String(existing.service))) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Token belongs to another department.',
      });
    }

    let updated;
    if (targetStatusOrAction === 'recall') {
      updated = await recallToken(tokenId, {
        actor: req.user,
        counterName: counterName || req.user.assignedCounter || '',
      });
    } else {
      updated = await updateTokenStatus(tokenId, targetStatusOrAction, {
        actor: req.user,
        counterName: counterName || req.user.assignedCounter || '',
        counterId: counterId || null,
        notes: notes || '',
      });
    }

    res.status(200).json({
      success: true,
      message: `Token ${updated.tokenNumber} updated (${updated.status}).`,
      data: updated,
    });
  } catch (error) {
    if (error.message.includes('Invalid token state transition') || error.message.includes('already') || error.message.includes('Only tokens in CALLED')) {
      return res.status(400).json({ success: false, message: error.message });
    }
    next(error);
  }
}

export const officeRecallToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'recall');
export const officeServeToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'serving');
export const officeCompleteToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'completed');
export const officeSkipToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'skipped');
export const officeCancelToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'cancelled');
export const officeRequeueToken = (req, res, next) => performOfficeTokenAction(req, res, next, 'waiting');

/**
 * POST /api/office/tokens/walk-in
 * Issues a real MongoDB walk-in token from the office desk
 */
export async function officeIssueWalkInToken(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { serviceId, queueId, customerName, phone = '', customerEmail = '', partySize = 1, isPriority = false, priorityReason = '' } = req.body;

    if (!customerName || !customerName.trim()) {
      return res.status(400).json({ success: false, message: 'Customer name is required.' });
    }

    let targetQueue = null;
    if (queueId && mongoose.Types.ObjectId.isValid(queueId)) {
      targetQueue = await Queue.findOne({ _id: queueId, business: officeId });
    } else if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      targetQueue = await Queue.findOne({ service: serviceId, business: officeId });
    } else {
      targetQueue = await Queue.findOne({ business: officeId, status: 'active' });
    }

    if (!targetQueue) {
      return res.status(404).json({ success: false, message: 'No active queue found for this service/office.' });
    }

    const token = await bookToken({
      queueId: targetQueue._id,
      customerName: customerName.trim(),
      phone: phone.trim(),
      customerEmail: customerEmail.trim(),
      partySize: Math.max(1, Number(partySize) || 1),
      isPriority: Boolean(isPriority),
      priorityReason,
      priorityStatus: isPriority ? 'verified' : 'none',
    });

    res.status(201).json({
      success: true,
      message: `Walk-in token ${token.tokenNumber} issued.`,
      data: token,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/tokens/:tokenId/priority
 */
export async function officeReviewPriority(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { tokenId } = req.params;
    const { action, reason } = req.body;

    const existing = await Token.findById(tokenId).lean();
    if (!existing) return res.status(404).json({ success: false, message: 'Token not found.' });
    if (!assertBelongsToOffice(existing.business, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const updated = await reviewPriorityToken(tokenId, {
      action,
      reason,
      reviewedBy: req.user._id,
    });

    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/services
 */
export async function getOfficeServices(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const [services, queues, waitingCounts] = await Promise.all([
      Service.find({ business: officeId }).sort({ createdAt: 1 }).lean(),
      Queue.find({ business: officeId }).lean(),
      Token.aggregate([
        { $match: { business: officeId, status: { $in: ['waiting', 'calling', 'serving'] } } },
        { $group: { _id: '$service', count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = {};
    waitingCounts.forEach((c) => {
      if (c._id) countMap[c._id.toString()] = c.count;
    });

    const enriched = services.map((svc) => {
      const q = queues.find((item) => item.service.toString() === svc._id.toString());
      return {
        ...svc,
        queueId: q?._id || null,
        queueStatus: q?.status || 'active',
        activeTokensCount: countMap[svc._id.toString()] || 0,
      };
    });

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/services
 */
export async function createOfficeService(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const { name, description = '', prefix, averageServiceMinutes = 10, maxDailyTokens = 500, priorityEnabled = true } = req.body;
    if (!name || !name.trim() || !prefix || !prefix.trim()) {
      return res.status(400).json({ success: false, message: 'Service name and token prefix are required.' });
    }

    const cleanPrefix = prefix.trim().toUpperCase().slice(0, 10);
    const service = await Service.create({
      business: officeId,
      name: name.trim(),
      description: description.trim(),
      prefix: cleanPrefix,
      averageServiceMinutes: Math.max(1, Number(averageServiceMinutes) || 10),
      availability: 'AVAILABLE',
      isActive: true,
      tokenConfig: {
        prefix: cleanPrefix,
        startNumber: 100,
        maxDailyTokens: Math.max(1, Number(maxDailyTokens) || 500),
        priorityEnabled: Boolean(priorityEnabled),
      },
    });

    const openCounters = await Counter.countDocuments({ office: officeId, status: 'OPEN' });
    const totalCounters = await Counter.countDocuments({ office: officeId });

    const queue = await Queue.create({
      business: officeId,
      service: service._id,
      name: `${service.name} Queue`,
      status: 'active',
      activeCounters: Math.max(1, openCounters || 1),
      totalCounters: Math.max(1, totalCounters || 2),
      tokenSequence: 100,
    });

    await recordAuditLog({
      actor: req.user,
      officeId,
      action: 'SERVICE_CREATED',
      entityType: 'Service',
      entityId: service._id,
      summary: `Created service "${service.name}" (${cleanPrefix})`,
    });

    broadcastBusinessUpdate(officeId.toString(), { type: 'SERVICE_UPDATED' });

    res.status(201).json({ success: true, data: { service, queue } });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/services/:serviceId
 */
export async function updateOfficeService(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { serviceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(serviceId);
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    if (!assertBelongsToOffice(service.business, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const { name, description, prefix, averageServiceMinutes, isActive, availability, maxDailyTokens, priorityEnabled } = req.body;
    if (name && name.trim()) service.name = name.trim();
    if (description !== undefined) service.description = description.trim();
    if (prefix && prefix.trim()) service.prefix = prefix.trim().toUpperCase().slice(0, 10);
    if (averageServiceMinutes !== undefined) {
      service.averageServiceMinutes = Math.max(1, Number(averageServiceMinutes) || 10);
    }
    if (availability !== undefined) {
      service.availability = availability;
      service.isActive = availability === 'AVAILABLE';
    } else if (isActive !== undefined) {
      service.isActive = Boolean(isActive);
      service.availability = service.isActive ? 'AVAILABLE' : 'UNAVAILABLE';
    }

    service.tokenConfig = {
      ...(service.tokenConfig || {}),
      prefix: service.prefix,
      ...(maxDailyTokens !== undefined ? { maxDailyTokens: Math.max(1, Number(maxDailyTokens) || 500) } : {}),
      ...(priorityEnabled !== undefined ? { priorityEnabled: Boolean(priorityEnabled) } : {}),
    };

    await service.save();

    await Queue.updateMany(
      { service: service._id },
      { status: service.isActive ? 'active' : 'paused', name: `${service.name} Queue` }
    );

    await recordAuditLog({
      actor: req.user,
      officeId: service.business,
      action: 'SERVICE_UPDATED',
      entityType: 'Service',
      entityId: service._id,
      summary: `Updated service "${service.name}"`,
    });

    broadcastBusinessUpdate(service.business.toString(), { type: 'SERVICE_UPDATED' });
    res.status(200).json({ success: true, data: service });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/services/:serviceId/toggle
 */
export async function toggleOfficeService(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { serviceId } = req.params;
    const service = await Service.findById(serviceId);
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    if (!assertBelongsToOffice(service.business, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    service.isActive = !service.isActive;
    service.availability = service.isActive ? 'AVAILABLE' : 'UNAVAILABLE';
    await service.save();

    await Queue.updateMany(
      { service: service._id },
      { status: service.isActive ? 'active' : 'paused' }
    );

    await recordAuditLog({
      actor: req.user,
      officeId: service.business,
      action: service.isActive ? 'SERVICE_ENABLED' : 'SERVICE_DISABLED',
      entityType: 'Service',
      entityId: service._id,
      summary: `${service.isActive ? 'Enabled' : 'Disabled'} service "${service.name}"`,
    });

    broadcastBusinessUpdate(service.business.toString(), { type: 'SERVICE_UPDATED' });
    res.status(200).json({ success: true, data: service });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/office/services/:serviceId
 * Deletes an unused service/department, or safely archives it when historical tokens exist.
 */
export async function deleteOfficeService(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { serviceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(serviceId);
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    if (!assertBelongsToOffice(service.business, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const activeCount = await Token.countDocuments({
      service: service._id,
      status: { $in: ['waiting', 'calling', 'serving'] },
    });
    if (activeCount > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete a department with active waiting or serving tokens. Complete or cancel active tokens first.',
      });
    }

    const historyCount = await Token.countDocuments({ service: service._id });
    if (historyCount > 0) {
      service.isActive = false;
      service.availability = 'UNAVAILABLE';
      await service.save();
      await Queue.updateMany({ service: service._id }, { status: 'paused' });
      await Staff.updateMany({ office: service.business }, { $pull: { assignedServices: service._id } });
      await Counter.updateMany({ assignedService: service._id }, { assignedService: null });

      await recordAuditLog({
        actor: req.user,
        officeId: service.business,
        action: 'SERVICE_ARCHIVED',
        entityType: 'Service',
        entityId: service._id,
        summary: `Archived service "${service.name}" (preserved ${historyCount} historical tokens)`,
      });

      broadcastBusinessUpdate(service.business.toString(), { type: 'SERVICE_UPDATED' });
      return res.status(200).json({
        success: true,
        archived: true,
        message: `Service "${service.name}" deactivated & archived to preserve ${historyCount} historical tokens.`,
      });
    }

    await Queue.deleteMany({ service: service._id });
    await Staff.updateMany({ office: service.business }, { $pull: { assignedServices: service._id } });
    await Counter.updateMany({ assignedService: service._id }, { assignedService: null });
    await Service.findByIdAndDelete(service._id);

    await recordAuditLog({
      actor: req.user,
      officeId: service.business,
      action: 'SERVICE_DELETED',
      entityType: 'Service',
      entityId: service._id,
      summary: `Deleted unused service "${service.name}"`,
    });

    broadcastBusinessUpdate(service.business.toString(), { type: 'SERVICE_UPDATED' });
    res.status(200).json({ success: true, deleted: true, message: `Service "${service.name}" deleted.` });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/staff
 */
export async function getOfficeStaff(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const staffList = await Staff.find({ office: officeId })
      .populate('user', 'name email role accountStatus lastLoginAt')
      .populate('assignedServices', 'name prefix')
      .populate('assignedCounterId', 'name counterNumber status')
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, data: staffList });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/staff
 * Creates a User account + Staff profile assigned to this office
 */
export async function createOfficeStaff(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const {
      name,
      email,
      password = '',
      phone = '',
      assignedCounter = '',
      assignedCounterId = null,
      assignedServices = [],
      role = 'OFFICE_STAFF',
      specialization = '',
      isDoctor = false,
      sendInvite = true,
    } = req.body;
    if (!name || !email) {
      return res.status(400).json({ success: false, message: 'Name and email are required.' });
    }
    const cleanPassword = String(password || '').trim();
    if (cleanPassword && cleanPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    const requesterTier = getRoleTier(req.user.role);
    const allowedStaffRoles = ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'DOCTOR'];
    let requestedRole = allowedStaffRoles.includes(role) ? role : 'OFFICE_STAFF';
    if ((role === 'OFFICE_ADMIN' || role === 'HOSPITAL_ADMIN') && requesterTier === 'SUPER_ADMIN') {
      requestedRole = role;
    }
    const userRoleToSave = requestedRole === 'DOCTOR' ? 'HOSPITAL_STAFF' : requestedRole;

    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, message: 'A user with this email already exists.' });
    }

    const officeDoc = await Business.findById(officeId).select('name').lean();

    let resolvedCounterName = assignedCounter.trim();
    let validCounterId = null;
    if (assignedCounterId && mongoose.Types.ObjectId.isValid(assignedCounterId)) {
      const counterDoc = await Counter.findOne({ _id: assignedCounterId, office: officeId });
      if (counterDoc) {
        validCounterId = counterDoc._id;
        resolvedCounterName = counterDoc.name;
      }
    }

    const validServiceIds = Array.isArray(assignedServices)
      ? assignedServices.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const secretToHash = cleanPassword || crypto.randomBytes(24).toString('hex');
    const passwordHash = await User.hashPassword(secretToHash);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      phone: phone.trim(),
      role: userRoleToSave,
      accountStatus: 'ACTIVE',
      assignedOffice: officeId,
      assignedCounter: resolvedCounterName,
    });

    const staff = await Staff.create({
      user: user._id,
      name: name.trim(),
      email: normalizedEmail,
      phone: phone.trim(),
      office: officeId,
      assignedCounter: resolvedCounterName,
      assignedCounterId: validCounterId,
      assignedServices: validServiceIds,
      specialization: specialization ? specialization.trim() : '',
      isDoctor: Boolean(isDoctor || requestedRole === 'DOCTOR'),
      role: requestedRole,
      status: 'ACTIVE',
    });

    if (validCounterId) {
      await Counter.findByIdAndUpdate(validCounterId, {
        assignedStaff: staff._id,
        assignedStaffUser: user._id,
      });
    }
    if (validServiceIds.length > 0) {
      await Service.updateMany(
        { _id: { $in: validServiceIds }, business: officeId },
        { $addToSet: { assignedStaff: staff._id } }
      );
    }

    let inviteSetupIssued = false;
    if (sendInvite !== false) {
      const setupToken = !cleanPassword ? await createPasswordSetupToken(user) : '';
      inviteSetupIssued = Boolean(setupToken);
      await dispatchInviteEmail({
        user,
        officeId,
        officeName: officeDoc?.name || 'QueueLess Office',
        roleLabel: Boolean(isDoctor || requestedRole === 'DOCTOR') ? 'Doctor / Medical Staff' : requestedRole,
        setupToken,
        isReset: false,
      });
    }

    await recordAuditLog({
      actor: req.user,
      officeId,
      action: 'STAFF_ADDED',
      entityType: 'Staff',
      entityId: staff._id,
      summary: `Added ${requestedRole} "${staff.name}" (${staff.email})${inviteSetupIssued ? ' with email activation link' : ''}`,
    });

    const populated = await Staff.findById(staff._id)
      .populate('user', 'name email role accountStatus')
      .populate('assignedServices', 'name prefix')
      .populate('assignedCounterId', 'name counterNumber status');

    res.status(201).json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/staff/:staffId
 */
export async function updateOfficeStaff(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { staffId } = req.params;
    const staff = await Staff.findById(staffId);
    if (!staff) return res.status(404).json({ success: false, message: 'Staff member not found.' });
    if (!assertBelongsToOffice(staff.office, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const { name, phone, assignedCounter, assignedCounterId, assignedServices, status, specialization, isDoctor, role } = req.body;
    const prevServiceIds = (staff.assignedServices || []).map((id) => id.toString());
    if (name && name.trim()) staff.name = name.trim();
    if (phone !== undefined) staff.phone = phone.trim();
    if (status) staff.status = status;
    if (specialization !== undefined) staff.specialization = specialization.trim();
    if (isDoctor !== undefined) staff.isDoctor = Boolean(isDoctor);
    if (role && ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'DOCTOR'].includes(role)) {
      staff.role = role;
      if (role === 'DOCTOR') staff.isDoctor = true;
    }
    if (Array.isArray(assignedServices)) {
      staff.assignedServices = assignedServices.filter((id) => mongoose.Types.ObjectId.isValid(id));
    }

    if (assignedCounterId !== undefined) {
      // Clear previous counter assignment
      if (staff.assignedCounterId) {
        await Counter.findByIdAndUpdate(staff.assignedCounterId, {
          assignedStaff: null,
          assignedStaffUser: null,
        });
      }
      if (assignedCounterId && mongoose.Types.ObjectId.isValid(assignedCounterId)) {
        const counterDoc = await Counter.findOne({ _id: assignedCounterId, office: staff.office });
        if (counterDoc) {
          staff.assignedCounterId = counterDoc._id;
          staff.assignedCounter = counterDoc.name;
          counterDoc.assignedStaff = staff._id;
          counterDoc.assignedStaffUser = staff.user;
          await counterDoc.save();
        }
      } else {
        staff.assignedCounterId = null;
        staff.assignedCounter = assignedCounter !== undefined ? assignedCounter.trim() : '';
      }
    } else if (assignedCounter !== undefined) {
      staff.assignedCounter = assignedCounter.trim();
    }

    await staff.save();

    if (Array.isArray(assignedServices)) {
      const nextIds = (staff.assignedServices || []).map((id) => id.toString());
      const removed = prevServiceIds.filter((id) => !nextIds.includes(id));
      const added = nextIds.filter((id) => !prevServiceIds.includes(id));
      if (removed.length > 0) {
        await Service.updateMany({ _id: { $in: removed } }, { $pull: { assignedStaff: staff._id } });
      }
      if (added.length > 0) {
        await Service.updateMany({ _id: { $in: added } }, { $addToSet: { assignedStaff: staff._id } });
      }
    }

    if (staff.user) {
      const userUpdates = {
        name: staff.name,
        phone: staff.phone,
        assignedCounter: staff.assignedCounter,
      };
      if (role && ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'DOCTOR'].includes(role)) {
        userUpdates.role = role === 'DOCTOR' ? 'HOSPITAL_STAFF' : role;
      }
      if (status === 'INACTIVE') userUpdates.accountStatus = 'INACTIVE';
      else if (status === 'ACTIVE') userUpdates.accountStatus = 'ACTIVE';
      await User.findByIdAndUpdate(staff.user, userUpdates);
    }

    await recordAuditLog({
      actor: req.user,
      officeId: staff.office,
      action: 'STAFF_UPDATED',
      entityType: 'Staff',
      entityId: staff._id,
      summary: `Updated staff "${staff.name}" (Counter: ${staff.assignedCounter || 'Unassigned'}, Status: ${staff.status})`,
    });

    const populated = await Staff.findById(staff._id)
      .populate('user', 'name email role accountStatus')
      .populate('assignedServices', 'name prefix')
      .populate('assignedCounterId', 'name counterNumber status');

    res.status(200).json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/office/staff/:staffId
 * Deactivates/archives staff when historical tokens reference them, or deletes unused staff records.
 */
export async function deleteOfficeStaff(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { staffId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(staffId)) {
      return res.status(400).json({ success: false, message: 'Invalid staff ID.' });
    }
    const staff = await Staff.findById(staffId);
    if (!staff) return res.status(404).json({ success: false, message: 'Staff member not found.' });
    if (!assertBelongsToOffice(staff.office, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    if (staff.assignedCounterId) {
      await Counter.findByIdAndUpdate(staff.assignedCounterId, {
        assignedStaff: null,
        assignedStaffUser: null,
      });
    }
    await Service.updateMany({ business: staff.office }, { $pull: { assignedStaff: staff._id } });

    const tokenRefCount = await Token.countDocuments({
      business: staff.office,
      $or: [
        { assignedStaff: staff._id },
        ...(staff.user ? [{ assignedStaffUser: staff.user }] : []),
      ],
    });

    if (tokenRefCount > 0) {
      staff.status = 'INACTIVE';
      staff.assignedCounterId = null;
      staff.assignedCounter = '';
      await staff.save();
      if (staff.user) {
        await User.findByIdAndUpdate(staff.user, { accountStatus: 'INACTIVE', assignedCounter: '' });
      }
      await recordAuditLog({
        actor: req.user,
        officeId: staff.office,
        action: 'STAFF_DEACTIVATED',
        entityType: 'Staff',
        entityId: staff._id,
        summary: `Deactivated staff "${staff.name}" (preserved ${tokenRefCount} historical token references)`,
      });
      return res.status(200).json({
        success: true,
        archived: true,
        message: `Staff "${staff.name}" deactivated to preserve historical token records.`,
      });
    }

    if (staff.user && !['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
      await User.findByIdAndDelete(staff.user);
    }
    await Staff.findByIdAndDelete(staff._id);

    await recordAuditLog({
      actor: req.user,
      officeId: staff.office,
      action: 'STAFF_DELETED',
      entityType: 'Staff',
      entityId: staff._id,
      summary: `Removed staff member "${staff.name}" (${staff.email})`,
    });

    res.status(200).json({ success: true, deleted: true, message: `Staff member "${staff.name}" removed.` });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/staff/:staffId/tokens
 * Returns tokens handled by or assigned to a specific staff member / doctor.
 */
export async function getStaffTokenHistory(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { staffId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(staffId)) {
      return res.status(400).json({ success: false, message: 'Invalid staff ID.' });
    }
    const staff = await Staff.findById(staffId).lean();
    if (!staff) return res.status(404).json({ success: false, message: 'Staff member not found.' });
    if (!assertBelongsToOffice(staff.office, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const orClauses = [{ assignedStaff: staff._id }];
    if (staff.user) orClauses.push({ assignedStaffUser: staff.user });
    if (staff.assignedCounter) orClauses.push({ assignedCounter: staff.assignedCounter });

    const tokens = await Token.find({
      business: staff.office,
      $or: orClauses,
    })
      .populate('service', 'name prefix')
      .sort({ joinedAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json({
      success: true,
      data: { staff, tokens },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/counters
 */
export async function getOfficeCounters(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const counters = await Counter.find({ office: officeId })
      .populate('assignedStaff', 'name email status')
      .populate('assignedService', 'name prefix')
      .populate('currentToken', 'tokenNumber customerName status')
      .sort({ counterNumber: 1 })
      .lean();

    res.status(200).json({ success: true, data: counters });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/counters
 */
export async function createOfficeCounter(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const { name, counterNumber, assignedService = null, assignedStaff = null, status = 'OPEN' } = req.body;
    const existingMax = await Counter.findOne({ office: officeId }).sort({ counterNumber: -1 }).lean();
    const nextNum = counterNumber ? Number(counterNumber) : (existingMax?.counterNumber || 0) + 1;

    const counter = await Counter.create({
      office: officeId,
      counterNumber: nextNum,
      name: (name && name.trim()) || `Counter ${nextNum}`,
      assignedService: assignedService && mongoose.Types.ObjectId.isValid(assignedService) ? assignedService : null,
      assignedStaff: assignedStaff && mongoose.Types.ObjectId.isValid(assignedStaff) ? assignedStaff : null,
      status,
    });

    if (counter.assignedStaff) {
      const staffDoc = await Staff.findByIdAndUpdate(
        counter.assignedStaff,
        { assignedCounter: counter.name, assignedCounterId: counter._id },
        { new: true }
      );
      if (staffDoc?.user) {
        counter.assignedStaffUser = staffDoc.user;
        await counter.save();
        await User.findByIdAndUpdate(staffDoc.user, { assignedCounter: counter.name });
      }
    }

    await syncOfficeCounterCounts(officeId);

    await recordAuditLog({
      actor: req.user,
      officeId,
      action: 'COUNTER_CREATED',
      entityType: 'Counter',
      entityId: counter._id,
      summary: `Created ${counter.name} (#${counter.counterNumber})`,
    });

    broadcastBusinessUpdate(officeId.toString(), { type: 'COUNTER_UPDATED' });
    res.status(201).json({ success: true, data: counter });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/counters/:counterId
 */
export async function updateOfficeCounter(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { counterId } = req.params;
    const counter = await Counter.findById(counterId);
    if (!counter) return res.status(404).json({ success: false, message: 'Counter not found.' });
    if (!assertBelongsToOffice(counter.office, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const role = normalizeRole(req.user.role);
    const { name, status, assignedService, assignedStaff } = req.body;

    // OFFICE_STAFF can only toggle status of counters in their office, while admins can edit everything
    if (status) counter.status = status;
    if (role !== ROLES.OFFICE_STAFF) {
      if (name && name.trim()) counter.name = name.trim();
      if (assignedService !== undefined) {
        counter.assignedService =
          assignedService && mongoose.Types.ObjectId.isValid(assignedService) ? assignedService : null;
      }
      if (assignedStaff !== undefined) {
        if (counter.assignedStaff) {
          await Staff.findByIdAndUpdate(counter.assignedStaff, {
            assignedCounter: '',
            assignedCounterId: null,
          });
        }
        if (assignedStaff && mongoose.Types.ObjectId.isValid(assignedStaff)) {
          const staffDoc = await Staff.findOne({ _id: assignedStaff, office: counter.office });
          if (staffDoc) {
            counter.assignedStaff = staffDoc._id;
            counter.assignedStaffUser = staffDoc.user;
            staffDoc.assignedCounter = counter.name;
            staffDoc.assignedCounterId = counter._id;
            await staffDoc.save();
            if (staffDoc.user) {
              await User.findByIdAndUpdate(staffDoc.user, { assignedCounter: counter.name });
            }
          }
        } else {
          counter.assignedStaff = null;
          counter.assignedStaffUser = null;
        }
      }
    }

    await counter.save();
    await syncOfficeCounterCounts(counter.office);

    await recordAuditLog({
      actor: req.user,
      officeId: counter.office,
      action: 'COUNTER_UPDATED',
      entityType: 'Counter',
      entityId: counter._id,
      summary: `Updated ${counter.name} (Status: ${counter.status})`,
    });

    broadcastBusinessUpdate(counter.office.toString(), { type: 'COUNTER_UPDATED' });
    const populated = await Counter.findById(counter._id)
      .populate('assignedStaff', 'name email status')
      .populate('assignedService', 'name prefix')
      .populate('currentToken', 'tokenNumber customerName status');

    res.status(200).json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/office/counters/:counterId
 */
export async function deleteOfficeCounter(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    const { counterId } = req.params;
    const counter = await Counter.findById(counterId);
    if (!counter) return res.status(404).json({ success: false, message: 'Counter not found.' });
    if (!assertBelongsToOffice(counter.office, officeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }
    if (counter.currentToken) {
      return res.status(400).json({ success: false, message: 'Cannot delete a counter currently serving a token.' });
    }

    if (counter.assignedStaff) {
      await Staff.findByIdAndUpdate(counter.assignedStaff, {
        assignedCounter: '',
        assignedCounterId: null,
      });
    }

    await Counter.findByIdAndDelete(counter._id);
    await syncOfficeCounterCounts(counter.office);

    await recordAuditLog({
      actor: req.user,
      officeId: counter.office,
      action: 'COUNTER_DELETED',
      entityType: 'Counter',
      entityId: counter._id,
      summary: `Removed ${counter.name}`,
    });

    res.status(200).json({ success: true, message: 'Counter removed successfully.' });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/analytics
 */
export async function getOfficeAnalytics(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const { range = '7d' } = req.query;
    const now = new Date();
    const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    if (range === '30d') startDate.setDate(startDate.getDate() - 29);
    else if (range === '7d') startDate.setDate(startDate.getDate() - 6);

    const [
      statusSummary,
      dailyTraffic,
      hourlyDist,
      serviceBreakdown,
      staffBreakdown,
      feedbackList,
    ] = await Promise.all([
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: startDate } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Token.aggregate([
        { $match: { business: officeId, joinedAt: { $gte: startDate } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$joinedAt' } },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      ServiceHistory.aggregate([
        { $match: { business: officeId, date: { $gte: startDate } } },
        {
          $group: {
            _id: '$hourOfDay',
            count: { $sum: 1 },
            avgWait: { $avg: '$waitDurationMins' },
            avgService: { $avg: '$serviceDurationMins' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      ServiceHistory.aggregate([
        { $match: { business: officeId } },
        {
          $group: {
            _id: '$service',
            servedCount: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            skippedCount: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            avgWaitMins: { $avg: '$waitDurationMins' },
            avgServiceMins: { $avg: '$serviceDurationMins' },
          },
        },
        {
          $lookup: {
            from: 'services',
            localField: '_id',
            foreignField: '_id',
            as: 'serviceDoc',
          },
        },
        { $unwind: { path: '$serviceDoc', preserveNullAndEmptyArrays: true } },
      ]),
      Token.aggregate([
        { $match: { business: officeId, assignedStaff: { $ne: null }, joinedAt: { $gte: startDate } } },
        {
          $group: {
            _id: '$assignedStaff',
            handled: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: '_id',
            foreignField: '_id',
            as: 'staffUser',
          },
        },
        { $unwind: { path: '$staffUser', preserveNullAndEmptyArrays: true } },
      ]),
      Feedback.find({ office: officeId })
        .populate('service', 'name')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean(),
    ]);

    res.status(200).json({
      success: true,
      data: {
        range,
        statusSummary,
        dailyTraffic,
        hourlyDistribution: hourlyDist,
        serviceBreakdown: serviceBreakdown.map((s) => ({
          serviceId: s._id,
          name: s.serviceDoc?.name || 'Service',
          prefix: s.serviceDoc?.prefix || '',
          servedCount: s.servedCount,
          skippedCount: s.skippedCount,
          avgWaitMins: Math.round(s.avgWaitMins || 0),
          avgServiceMins: Math.round(s.avgServiceMins || 0),
        })),
        staffBreakdown: staffBreakdown.map((st) => ({
          staffId: st._id,
          name: st.staffUser?.name || 'Staff Member',
          email: st.staffUser?.email || '',
          handled: st.handled,
          completed: st.completed,
          skipped: st.skipped,
        })),
        feedback: feedbackList,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/history
 */
export async function getOfficeHistory(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const { status, serviceId, search, date, limit = 100 } = req.query;
    const filter = { business: officeId };

    if (status && status !== 'ALL') {
      const sMap = {
        WAITING: 'waiting',
        CALLED: 'calling',
        SERVING: 'serving',
        COMPLETED: 'completed',
        SKIPPED: 'skipped',
        CANCELLED: 'cancelled',
      };
      filter.status = sMap[status.toUpperCase()] || status.toLowerCase();
    }
    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      filter.service = new mongoose.Types.ObjectId(serviceId);
    }
    if (date) {
      filter.bookingDate = date;
    }
    if (search && search.trim()) {
      const q = search.trim();
      filter.$or = [
        { tokenNumber: { $regex: q, $options: 'i' } },
        { customerName: { $regex: q, $options: 'i' } },
      ];
    }

    const [tokens, auditLogs] = await Promise.all([
      Token.find(filter)
        .populate('service', 'name prefix')
        .populate('assignedStaff', 'name email')
        .sort({ joinedAt: -1 })
        .limit(Math.min(250, Number(limit) || 100))
        .lean(),
      AuditLog.find({ office: officeId })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    res.status(200).json({
      success: true,
      data: {
        tokens,
        auditLogs,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/audit-logs
 */
export async function getOfficeAuditLogs(req, res, next) {
  try {
    const officeId = req.scopedOfficeId ? new mongoose.Types.ObjectId(req.scopedOfficeId) : null;
    const role = normalizeRole(req.user.role);
    const filter = officeId ? { office: officeId } : (role === ROLES.SUPER_ADMIN ? {} : { office: null });

    const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(150).lean();
    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/offices
 * Lists offices (all for SUPER_ADMIN, assigned office only for OFFICE_ADMIN/OFFICE_STAFF)
 */
export async function getOffices(req, res, next) {
  try {
    const role = normalizeRole(req.user.role);
    const filter = role === ROLES.SUPER_ADMIN ? {} : { _id: req.scopedOfficeId };

    const offices = await Business.find(filter)
      .populate('officeAdmin', 'name email phone accountStatus')
      .sort({ createdAt: -1 })
      .lean();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const officeIds = offices.map((o) => o._id);
    const [tokenAgg, staffAgg, serviceAgg, counterAgg] = await Promise.all([
      Token.aggregate([
        { $match: { business: { $in: officeIds } } },
        {
          $group: {
            _id: '$business',
            totalToday: { $sum: { $cond: [{ $gte: ['$joinedAt', startOfToday] }, 1, 0] } },
            waiting: { $sum: { $cond: [{ $in: ['$status', ['waiting', 'calling']] }, 1, 0] } },
            serving: { $sum: { $cond: [{ $eq: ['$status', 'serving'] }, 1, 0] } },
            completedToday: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$status', 'completed'] }, { $gte: ['$joinedAt', startOfToday] }] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Staff.aggregate([
        { $match: { office: { $in: officeIds } } },
        { $group: { _id: '$office', count: { $sum: 1 } } },
      ]),
      Service.aggregate([
        { $match: { business: { $in: officeIds } } },
        { $group: { _id: '$business', count: { $sum: 1 } } },
      ]),
      Counter.aggregate([
        { $match: { office: { $in: officeIds } } },
        {
          $group: {
            _id: '$office',
            total: { $sum: 1 },
            open: { $sum: { $cond: [{ $eq: ['$status', 'OPEN'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const tMap = Object.fromEntries(tokenAgg.map((t) => [t._id.toString(), t]));
    const stMap = Object.fromEntries(staffAgg.map((s) => [s._id.toString(), s.count]));
    const svMap = Object.fromEntries(serviceAgg.map((s) => [s._id.toString(), s.count]));
    const cMap = Object.fromEntries(counterAgg.map((c) => [c._id.toString(), c]));

    const enriched = offices.map((o) => {
      const idStr = o._id.toString();
      return {
        ...o,
        stats: {
          totalToday: tMap[idStr]?.totalToday || 0,
          waiting: tMap[idStr]?.waiting || 0,
          serving: tMap[idStr]?.serving || 0,
          completedToday: tMap[idStr]?.completedToday || 0,
          staffCount: stMap[idStr] || 0,
          servicesCount: svMap[idStr] || 0,
          openCounters: cMap[idStr]?.open || 0,
          totalCounters: cMap[idStr]?.total || o.numberOfCounters || 1,
        },
      };
    });

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/offices/:officeId
 * Full office profile with office admin, departments, staff, counters, and counts
 */
export async function getOfficeById(req, res, next) {
  try {
    const { officeId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(officeId)) {
      return res.status(400).json({ success: false, message: 'Invalid office ID.' });
    }
    if (!assertBelongsToOffice(officeId, req.scopedOfficeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const office = await Business.findById(officeId)
      .populate('officeAdmin', 'name email phone role accountStatus lastLoginAt')
      .lean();
    if (!office) {
      return res.status(404).json({ success: false, message: 'Office not found.' });
    }

    const [services, staff, counters, totalTokens, activeTokens] = await Promise.all([
      Service.find({ business: office._id }).sort({ createdAt: 1 }).lean(),
      Staff.find({ office: office._id }).populate('assignedServices', 'name prefix').lean(),
      Counter.find({ office: office._id }).populate('assignedStaff', 'name email').populate('assignedService', 'name prefix').sort({ counterNumber: 1 }).lean(),
      Token.countDocuments({ business: office._id }),
      Token.countDocuments({ business: office._id, status: { $in: ['waiting', 'calling', 'serving'] } }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        office,
        services,
        staff,
        counters,
        summary: {
          totalServices: services.length,
          activeServices: services.filter((s) => s.isActive).length,
          totalStaff: staff.length,
          activeStaff: staff.filter((s) => s.status === 'ACTIVE').length,
          totalCounters: counters.length,
          openCounters: counters.filter((c) => c.status === 'OPEN').length,
          totalTokens,
          activeTokens,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/offices (SUPER_ADMIN only)
 */
export async function createOffice(req, res, next) {
  try {
    const {
      name,
      officeCode,
      category = 'other',
      description = '',
      address,
      city = 'Metro City',
      state = '',
      pincode = '',
      contactEmail = '',
      contactPhone = '',
      operatingHours = '09:00 AM - 06:00 PM',
      numberOfCounters = 3,
      status = 'ACTIVE',
      defaultServiceName = 'General Inquiry',
      defaultServicePrefix = 'GEN',
      adminName,
      adminEmail,
      adminPassword = '',
      adminPhone = '',
    } = req.body;

    if (!name || !address) {
      return res.status(400).json({ success: false, message: 'Office name and address are required.' });
    }

    const code = (officeCode && officeCode.trim().toUpperCase()) ||
      `OFF-${name.replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase()}-${Math.floor(10 + Math.random() * 90)}`;

    const existingCode = await Business.findOne({ officeCode: code }).lean();
    if (existingCode) {
      return res.status(409).json({
        success: false,
        message: `Office code "${code}" is already registered to another office.`,
      });
    }

    const hasAdminDraft = Boolean(adminName && adminEmail);
    const normalizedAdminEmail = hasAdminDraft ? String(adminEmail).toLowerCase().trim() : '';
    const cleanAdminPassword = String(adminPassword || '').trim();
    if (cleanAdminPassword && cleanAdminPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Administrator password must be at least 6 characters long.',
      });
    }
    if (normalizedAdminEmail) {
      const existingAdminUser = await User.findOne({ email: normalizedAdminEmail }).lean();
      if (existingAdminUser) {
        return res.status(409).json({
          success: false,
          message: `Administrator email "${normalizedAdminEmail}" is already in use.`,
        });
      }
    }

    const categoryNames = {
      hospital: 'Hospital',
      bank: 'Bank',
      salon: 'Salon & Spa',
      govt: 'Govt Office',
      cafeteria: 'Cafeteria',
      other: 'Service Office',
    };

    const officeStatus = ['ACTIVE', 'INACTIVE', 'MAINTENANCE'].includes(status) ? status : 'ACTIVE';

    const office = await Business.create({
      name: name.trim(),
      officeCode: code,
      category,
      categoryName: categoryNames[category] || 'Service Office',
      description: String(description || '').trim(),
      address: address.trim(),
      city: city.trim(),
      state: String(state || '').trim(),
      pincode: String(pincode || '').trim(),
      contactEmail: contactEmail.trim(),
      contactPhone: contactPhone.trim(),
      contactDetails: { email: contactEmail.trim(), phone: contactPhone.trim() },
      operatingHours: operatingHours.trim(),
      openHours: operatingHours.trim(),
      numberOfCounters: Math.max(1, Number(numberOfCounters) || 3),
      status: officeStatus,
      isActive: officeStatus === 'ACTIVE',
      owner: req.user._id,
    });

    // Create default counters
    const counterDocs = [];
    for (let i = 1; i <= office.numberOfCounters; i++) {
      counterDocs.push({
        office: office._id,
        counterNumber: i,
        name: `Counter ${i}`,
        status: 'OPEN',
      });
    }
    await Counter.insertMany(counterDocs);

    // Create initial service & queue so customers can book right away
    const svcPrefix = (defaultServicePrefix || 'GEN').trim().toUpperCase().slice(0, 10);
    const service = await Service.create({
      business: office._id,
      name: defaultServiceName.trim(),
      prefix: svcPrefix,
      averageServiceMinutes: 10,
      availability: 'AVAILABLE',
      isActive: true,
    });

    await Queue.create({
      business: office._id,
      service: service._id,
      name: `${service.name} Queue`,
      activeCounters: office.numberOfCounters,
      totalCounters: office.numberOfCounters,
      status: 'active',
    });

    // Optional initial Office Admin creation (with password OR email activation link)
    let createdAdmin = null;
    if (hasAdminDraft) {
      const secretToHash = cleanAdminPassword || crypto.randomBytes(24).toString('hex');
      const passwordHash = await User.hashPassword(secretToHash);
      const adminUser = await User.create({
        name: adminName.trim(),
        email: normalizedAdminEmail,
        phone: String(adminPhone || '').trim(),
        passwordHash,
        role: category === 'hospital' ? 'HOSPITAL_ADMIN' : 'OFFICE_ADMIN',
        assignedOffice: office._id,
        accountStatus: 'ACTIVE',
      });
      office.officeAdmin = adminUser._id;
      await office.save();

      await Staff.create({
        user: adminUser._id,
        name: adminUser.name,
        email: adminUser.email,
        phone: adminUser.phone || '',
        office: office._id,
        role: category === 'hospital' ? 'HOSPITAL_ADMIN' : 'OFFICE_ADMIN',
        status: 'ACTIVE',
      });

      const setupToken = !cleanAdminPassword ? await createPasswordSetupToken(adminUser) : '';
      await dispatchInviteEmail({
        user: adminUser,
        officeId: office._id,
        officeName: office.name,
        roleLabel: category === 'hospital' ? 'Hospital Administrator' : 'Office Administrator',
        setupToken,
        isReset: false,
      });
      createdAdmin = adminUser.toJSON();
    }

    await recordAuditLog({
      actor: req.user,
      officeId: office._id,
      action: 'OFFICE_CREATED',
      entityType: 'Office',
      entityId: office._id,
      summary: `Created new office "${office.name}" (${office.officeCode})`,
    });

    broadcastBusinessUpdate(office._id.toString(), { type: 'OFFICE_CREATED' });
    res.status(201).json({
      success: true,
      data: office,
      admin: createdAdmin,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/offices/:officeId
 */
export async function updateOfficeDetails(req, res, next) {
  try {
    const officeId = req.params.officeId || (await getEffectiveOfficeId(req));
    if (!mongoose.Types.ObjectId.isValid(officeId)) {
      return res.status(400).json({ success: false, message: 'Invalid office ID.' });
    }
    if (!assertBelongsToOffice(officeId, req.scopedOfficeId, req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office.' });
    }

    const office = await Business.findById(officeId);
    if (!office) return res.status(404).json({ success: false, message: 'Office not found.' });

    const {
      name,
      officeCode,
      description,
      category,
      address,
      city,
      state,
      pincode,
      contactEmail,
      contactPhone,
      operatingHours,
      numberOfCounters,
      status,
    } = req.body;

    if (officeCode && officeCode.trim()) {
      const normalizedCode = officeCode.trim().toUpperCase();
      if (normalizedCode !== office.officeCode) {
        const dup = await Business.findOne({ officeCode: normalizedCode, _id: { $ne: office._id } }).lean();
        if (dup) {
          return res.status(409).json({
            success: false,
            message: `Office code "${normalizedCode}" is already used by another office.`,
          });
        }
        office.officeCode = normalizedCode;
      }
    }

    const categoryNames = {
      hospital: 'Hospital',
      bank: 'Bank',
      salon: 'Salon & Spa',
      govt: 'Govt Office',
      cafeteria: 'Cafeteria',
      other: 'Service Office',
    };

    if (name && name.trim()) office.name = name.trim();
    if (description !== undefined) office.description = String(description).trim();
    if (category) {
      office.category = category;
      office.categoryName = categoryNames[category] || 'Service Office';
    }
    if (address && address.trim()) office.address = address.trim();
    if (city && city.trim()) office.city = city.trim();
    if (state !== undefined) office.state = String(state).trim();
    if (pincode !== undefined) office.pincode = String(pincode).trim();
    if (contactEmail !== undefined) {
      office.contactEmail = contactEmail.trim();
      office.contactDetails = { ...(office.contactDetails || {}), email: contactEmail.trim() };
    }
    if (contactPhone !== undefined) {
      office.contactPhone = contactPhone.trim();
      office.contactDetails = { ...(office.contactDetails || {}), phone: contactPhone.trim() };
    }
    if (operatingHours && operatingHours.trim()) {
      office.operatingHours = operatingHours.trim();
      office.openHours = operatingHours.trim();
    }
    if (numberOfCounters !== undefined) {
      office.numberOfCounters = Math.max(1, Number(numberOfCounters) || 1);
    }
    if (status && normalizeRole(req.user.role) === ROLES.SUPER_ADMIN) {
      office.status = status;
      office.isActive = status === 'ACTIVE';
    }

    await office.save();

    await recordAuditLog({
      actor: req.user,
      officeId: office._id,
      action: 'OFFICE_UPDATED',
      entityType: 'Office',
      entityId: office._id,
      summary: `Updated office details for "${office.name}"`,
    });

    broadcastBusinessUpdate(office._id.toString(), { type: 'OFFICE_UPDATED' });
    res.status(200).json({ success: true, data: office });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/offices/:officeId/status (SUPER_ADMIN only)
 */
export async function toggleOfficeStatus(req, res, next) {
  try {
    const { officeId } = req.params;
    const { status } = req.body;
    const office = await Business.findById(officeId);
    if (!office) return res.status(404).json({ success: false, message: 'Office not found.' });

    const nextStatus = status || (office.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
    office.status = nextStatus;
    office.isActive = nextStatus === 'ACTIVE';
    await office.save();

    await recordAuditLog({
      actor: req.user,
      officeId: office._id,
      action: 'OFFICE_STATUS_CHANGED',
      entityType: 'Office',
      entityId: office._id,
      summary: `Changed office "${office.name}" status to ${nextStatus}`,
    });

    broadcastBusinessUpdate(office._id.toString(), { type: 'OFFICE_STATUS_CHANGED', status: nextStatus });
    res.status(200).json({ success: true, data: office });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/offices/:officeId/admin (SUPER_ADMIN only)
 * Assign or create an OFFICE_ADMIN for an office
 */
export async function assignOfficeAdmin(req, res, next) {
  try {
    const { officeId } = req.params;
    const { name, email, password = '', phone = '', existingUserId } = req.body;

    const office = await Business.findById(officeId);
    if (!office) return res.status(404).json({ success: false, message: 'Office not found.' });

    let adminUser;
    let setupToken = '';
    const adminRole = office.category === 'hospital' ? 'HOSPITAL_ADMIN' : 'OFFICE_ADMIN';

    if (existingUserId && mongoose.Types.ObjectId.isValid(existingUserId)) {
      adminUser = await User.findById(existingUserId);
      if (!adminUser) return res.status(404).json({ success: false, message: 'User not found.' });
      adminUser.role = adminRole;
      adminUser.assignedOffice = office._id;
      adminUser.accountStatus = 'ACTIVE';
      await adminUser.save();
    } else {
      if (!name || !email) {
        return res.status(400).json({ success: false, message: 'Admin name and email are required.' });
      }
      const cleanPass = String(password || '').trim();
      if (cleanPass && cleanPass.length < 6) {
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
      }
      const normalizedEmail = email.toLowerCase().trim();
      const exists = await User.findOne({ email: normalizedEmail });
      if (exists) {
        return res.status(409).json({ success: false, message: 'A user with this email already exists.' });
      }
      const secretToHash = cleanPass || crypto.randomBytes(24).toString('hex');
      const passwordHash = await User.hashPassword(secretToHash);
      adminUser = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        phone: phone.trim(),
        role: adminRole,
        assignedOffice: office._id,
        accountStatus: 'ACTIVE',
      });
      if (!cleanPass) {
        setupToken = await createPasswordSetupToken(adminUser);
      }
    }

    office.officeAdmin = adminUser._id;
    await office.save();

    const existingStaff = await Staff.findOne({ user: adminUser._id });
    if (!existingStaff) {
      await Staff.create({
        user: adminUser._id,
        name: adminUser.name,
        email: adminUser.email,
        phone: adminUser.phone || '',
        office: office._id,
        role: adminRole,
        status: 'ACTIVE',
      });
    } else {
      existingStaff.office = office._id;
      existingStaff.role = adminRole;
      existingStaff.status = 'ACTIVE';
      await existingStaff.save();
    }

    await dispatchInviteEmail({
      user: adminUser,
      officeId: office._id,
      officeName: office.name,
      roleLabel: adminRole === 'HOSPITAL_ADMIN' ? 'Hospital Administrator' : 'Office Administrator',
      setupToken,
      isReset: false,
    });

    await recordAuditLog({
      actor: req.user,
      officeId: office._id,
      action: 'OFFICE_ADMIN_ASSIGNED',
      entityType: 'Office',
      entityId: office._id,
      summary: `Assigned ${adminUser.name} (${adminUser.email}) as Office Admin for ${office.name}`,
    });

    res.status(200).json({
      success: true,
      message: `Office Admin assigned to ${office.name}.`,
      data: { office, admin: adminUser.toJSON() },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/admins (SUPER_ADMIN only)
 * View all office & hospital administrators and office assignments
 */
export async function getOfficeAdmins(req, res, next) {
  try {
    const admins = await User.find({
      role: { $in: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'admin'] },
    })
      .select(SAFE_USER_SELECT)
      .populate('assignedOffice', 'name officeCode city category status isActive')
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, data: admins });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/admins/:userId/reset-access (SUPER_ADMIN only)
 * Generates a secure 24h setup/reset token and emails instructions via SMTP.
 */
export async function resetOfficeAdminAccess(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid administrator ID.' });
    }

    const adminUser = await User.findById(userId).populate('assignedOffice', 'name');
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Administrator account not found.' });
    }

    const setupToken = await createPasswordSetupToken(adminUser);
    const officeName = adminUser.assignedOffice?.name || 'QueueLess Office';
    const officeId = adminUser.assignedOffice?._id || null;

    await dispatchInviteEmail({
      user: adminUser,
      officeId,
      officeName,
      roleLabel: normalizeRole(adminUser.role),
      setupToken,
      isReset: true,
    });

    await recordAuditLog({
      actor: req.user,
      officeId,
      action: 'ADMIN_ACCESS_RESET',
      entityType: 'User',
      entityId: adminUser._id,
      summary: `Sent secure password setup / access reset email to ${adminUser.email}`,
    });

    res.status(200).json({
      success: true,
      message: `Secure access setup link sent to ${adminUser.email}.`,
      ...(process.env.NODE_ENV === 'test' ? { resetToken: setupToken } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/super-stats (SUPER_ADMIN only)
 * System-wide statistics across all offices
 */
export async function getSuperAdminStats(req, res, next) {
  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      totalOffices,
      activeOffices,
      totalOfficeAdmins,
      totalStaff,
      totalCustomers,
      totalTokens,
      todayTokens,
      activeWaiting,
      currentlyServing,
      completedToday,
      skippedToday,
      totalCounters,
      totalServices,
    ] = await Promise.all([
      Business.countDocuments(),
      Business.countDocuments({ status: 'ACTIVE' }),
      User.countDocuments({ role: { $in: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'admin'] } }),
      Staff.countDocuments({ status: 'ACTIVE' }),
      User.countDocuments({ role: { $in: ['CUSTOMER', 'customer'] } }),
      Token.countDocuments(),
      Token.countDocuments({ joinedAt: { $gte: startOfToday } }),
      Token.countDocuments({ status: { $in: ['waiting', 'calling'] } }),
      Token.countDocuments({ status: 'serving' }),
      Token.countDocuments({ status: 'completed', joinedAt: { $gte: startOfToday } }),
      Token.countDocuments({ status: 'skipped', joinedAt: { $gte: startOfToday } }),
      Counter.countDocuments({ status: 'OPEN' }),
      Service.countDocuments(),
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalOffices,
        activeOffices,
        inactiveOffices: totalOffices - activeOffices,
        totalOfficeAdmins,
        totalStaff,
        totalCustomers,
        totalTokens,
        todayTokens,
        activeWaiting,
        currentlyServing,
        completedToday,
        skippedToday,
        openCounters: totalCounters,
        totalServices,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/feedback
 */
export async function getOfficeFeedback(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const feedback = await Feedback.find({ office: officeId })
      .populate('service', 'name prefix')
      .populate('token', 'tokenNumber')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.status(200).json({ success: true, data: feedback });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/email-logs
 * Returns email notification delivery logs scoped to the office
 */
export async function getOfficeEmailLogs(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const logs = await EmailLog.find({ office: officeId })
      .populate('token', 'tokenNumber customerName status')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/email-status
 * Checks SMTP configuration and connectivity without exposing any credentials
 */
export async function getOfficeEmailStatus(req, res, next) {
  try {
    const cfg = getSmtpConfig();
    const verification = await verifySmtpConnection();
    res.status(200).json({
      success: true,
      data: {
        isConfigured: cfg.isConfigured,
        host: cfg.host || null,
        port: cfg.port || null,
        fromEmail: cfg.fromEmail || null,
        fromName: cfg.fromName,
        verified: verification.verified,
        message: verification.message,
      },
    });
  } catch (error) {
    next(error);
  }
}

// =====================================================================
// ADMIN USER MANAGEMENT (Strict OFFICE_ADMIN / HOSPITAL_ADMIN / SUPER_ADMIN)
// =====================================================================

const SAFE_USER_SELECT = '-passwordHash -resetPasswordToken -resetPasswordExpires';

function isUserAccessibleByAdmin(targetUser, actor) {
  const actorRole = normalizeRole(actor.role);
  if (actorRole === ROLES.SUPER_ADMIN) return true;
  const targetRole = normalizeRole(targetUser.role);
  if (targetRole === ROLES.SUPER_ADMIN) return false;
  if (targetRole === ROLES.CUSTOMER) return true;
  const actorOfficeId = String(actor.assignedOffice?._id || actor.assignedOffice || '');
  const targetOfficeId = String(targetUser.assignedOffice?._id || targetUser.assignedOffice || '');
  return Boolean(actorOfficeId && targetOfficeId && actorOfficeId === targetOfficeId);
}

/**
 * GET /api/office/users
 * Lists users with search, role/status filtering, and token history counts.
 */
export async function getAdminUsers(req, res, next) {
  try {
    const actorRole = normalizeRole(req.user.role);
    const { search = '', role = 'ALL', status = 'ALL', officeId, page = 1, limit = 50 } = req.query;

    const query = {};
    if (actorRole !== ROLES.SUPER_ADMIN) {
      const scopedOffice = req.user.assignedOffice?._id || req.user.assignedOffice;
      query.$or = [
        { assignedOffice: scopedOffice },
        { role: { $in: ['CUSTOMER', 'customer'] } },
      ];
    } else if (officeId && mongoose.Types.ObjectId.isValid(officeId)) {
      query.assignedOffice = officeId;
    }

    if (search && search.trim()) {
      const rx = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const searchCond = [{ name: rx }, { email: rx }, { phone: rx }];
      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: searchCond }];
        delete query.$or;
      } else {
        query.$or = searchCond;
      }
    }

    if (role && role !== 'ALL') {
      const upperRole = String(role).trim().toUpperCase();
      const aliases = [upperRole];
      if (upperRole === 'CUSTOMER') aliases.push('customer');
      if (upperRole === 'OFFICE_STAFF') aliases.push('staff');
      if (upperRole === 'OFFICE_ADMIN') aliases.push('admin');
      query.role = { $in: aliases };
    }

    if (status && status !== 'ALL') {
      query.accountStatus = String(status).trim().toUpperCase();
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [users, total] = await Promise.all([
      User.find(query)
        .select(SAFE_USER_SELECT)
        .populate('assignedOffice', 'name officeCode category')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      User.countDocuments(query),
    ]);

    const userIds = users.map((u) => u._id);
    const tokenCounts = userIds.length
      ? await Token.aggregate([
          { $match: { user: { $in: userIds } } },
          {
            $group: {
              _id: '$user',
              totalTokens: { $sum: 1 },
              completedTokens: {
                $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] },
              },
              activeTokens: {
                $sum: {
                  $cond: [
                    { $in: ['$status', ['WAITING', 'CALLED', 'CALLING', 'SERVING']] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ])
      : [];

    const countMap = new Map(tokenCounts.map((c) => [String(c._id), c]));

    const enrichedUsers = users.map((u) => {
      const obj = u.toJSON();
      const tc = countMap.get(String(u._id)) || {
        totalTokens: 0,
        completedTokens: 0,
        activeTokens: 0,
      };
      return {
        ...obj,
        tokenStats: {
          total: tc.totalTokens,
          completed: tc.completedTokens,
          active: tc.activeTokens,
        },
      };
    });

    const scopeMatch =
      actorRole === ROLES.SUPER_ADMIN
        ? {}
        : {
            $or: [
              { assignedOffice: req.user.assignedOffice?._id || req.user.assignedOffice },
              { role: { $in: ['CUSTOMER', 'customer'] } },
            ],
          };

    const [allScopedTotal, activeCount, inactiveCount, customerCount] = await Promise.all([
      User.countDocuments(scopeMatch),
      User.countDocuments({ ...scopeMatch, accountStatus: 'ACTIVE' }),
      User.countDocuments({ ...scopeMatch, accountStatus: { $in: ['INACTIVE', 'SUSPENDED'] } }),
      User.countDocuments({ ...scopeMatch, role: { $in: ['CUSTOMER', 'customer'] } }),
    ]);

    res.status(200).json({
      success: true,
      data: enrichedUsers,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
      stats: {
        total: allScopedTotal,
        active: activeCount,
        inactive: inactiveCount,
        customers: customerCount,
        staffAndAdmins: Math.max(0, allScopedTotal - customerCount),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/users
 * Creates a new user account from the Admin Manage Users console.
 */
export async function createAdminUser(req, res, next) {
  try {
    const actorRole = normalizeRole(req.user.role);
    const {
      name,
      email,
      password,
      phone = '',
      role = 'CUSTOMER',
      accountStatus = 'ACTIVE',
      assignedOffice = null,
      assignedCounter = '',
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long',
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }

    const targetRole = normalizeRole(role);
    if (actorRole !== ROLES.SUPER_ADMIN && targetRole === ROLES.SUPER_ADMIN) {
      return res.status(403).json({
        success: false,
        message: 'Only Super Admins can create Super Admin accounts',
      });
    }

    let resolvedOffice = null;
    if (targetRole !== ROLES.CUSTOMER && targetRole !== ROLES.SUPER_ADMIN) {
      resolvedOffice =
        actorRole === ROLES.SUPER_ADMIN
          ? assignedOffice || req.scopedOfficeId || req.user.assignedOffice?._id || null
          : req.user.assignedOffice?._id || req.user.assignedOffice || null;
    }

    const validStatuses = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
    const safeStatus = validStatuses.includes(String(accountStatus).toUpperCase())
      ? String(accountStatus).toUpperCase()
      : 'ACTIVE';

    const passwordHash = await User.hashPassword(String(password));

    const created = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      phone: phone ? String(phone).trim() : '',
      role: targetRole,
      accountStatus: safeStatus,
      assignedOffice: resolvedOffice,
      assignedCounter: assignedCounter ? String(assignedCounter).trim() : '',
    });

    await created.populate('assignedOffice', 'name officeCode category');

    await recordAuditLog({
      actor: req.user,
      officeId: resolvedOffice || req.user.assignedOffice?._id || null,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: created._id,
      summary: `Admin ${req.user.email} created user ${created.email} (${targetRole})`,
    });

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: created.toJSON(),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/users/:userId
 * Updates user profile, role, office assignment, or password without exposing hashes.
 */
export async function updateAdminUser(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const target = await User.findById(userId).select(SAFE_USER_SELECT);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (!isUserAccessibleByAdmin(target, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to manage this user',
      });
    }

    const actorRole = normalizeRole(req.user.role);
    const { name, email, phone, role, accountStatus, assignedOffice, assignedCounter, password } =
      req.body;

    if (email && email.toLowerCase().trim() !== target.email) {
      const nextEmail = email.toLowerCase().trim();
      const dup = await User.findOne({ email: nextEmail, _id: { $ne: target._id } });
      if (dup) {
        return res.status(409).json({
          success: false,
          message: 'Another user already uses this email address',
        });
      }
      target.email = nextEmail;
    }

    if (name !== undefined && String(name).trim()) {
      target.name = String(name).trim();
    }
    if (phone !== undefined) {
      target.phone = String(phone).trim();
    }
    if (assignedCounter !== undefined) {
      target.assignedCounter = String(assignedCounter).trim();
    }

    if (role !== undefined) {
      const nextRole = normalizeRole(role);
      if (actorRole !== ROLES.SUPER_ADMIN && nextRole === ROLES.SUPER_ADMIN) {
        return res.status(403).json({
          success: false,
          message: 'Only Super Admins can assign Super Admin role',
        });
      }
      if (String(target._id) === String(req.user._id) && nextRole !== actorRole) {
        return res.status(400).json({
          success: false,
          message: 'You cannot change your own role while signed in',
        });
      }
      target.role = nextRole;
      if (nextRole === ROLES.CUSTOMER) {
        target.assignedOffice = null;
      } else if (actorRole !== ROLES.SUPER_ADMIN) {
        target.assignedOffice = req.user.assignedOffice?._id || req.user.assignedOffice || null;
      }
    }

    if (assignedOffice !== undefined && actorRole === ROLES.SUPER_ADMIN) {
      target.assignedOffice = assignedOffice || null;
    }

    if (accountStatus !== undefined) {
      const nextStatus = String(accountStatus).toUpperCase();
      if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(nextStatus)) {
        return res.status(400).json({ success: false, message: 'Invalid accountStatus value' });
      }
      if (String(target._id) === String(req.user._id) && nextStatus !== 'ACTIVE') {
        return res.status(400).json({
          success: false,
          message: 'You cannot deactivate your own currently signed-in account',
        });
      }
      target.accountStatus = nextStatus;
    }

    if (password && String(password).trim()) {
      if (String(password).length < 6) {
        return res.status(400).json({
          success: false,
          message: 'Password must be at least 6 characters long',
        });
      }
      target.passwordHash = await User.hashPassword(String(password));
    }

    await target.save();
    await target.populate('assignedOffice', 'name officeCode category');

    await recordAuditLog({
      actor: req.user,
      officeId: target.assignedOffice?._id || req.user.assignedOffice?._id || null,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: target._id,
      summary: `Admin ${req.user.email} updated user ${target.email}`,
    });

    res.status(200).json({
      success: true,
      message: 'User updated successfully',
      data: target.toJSON(),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/users/:userId/status
 * Activates, deactivates, or suspends a user account.
 */
export async function toggleAdminUserStatus(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const target = await User.findById(userId).select(SAFE_USER_SELECT);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (!isUserAccessibleByAdmin(target, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to manage this user',
      });
    }

    if (String(target._id) === String(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'You cannot deactivate or suspend your own active account',
      });
    }

    const requested = req.body?.accountStatus
      ? String(req.body.accountStatus).toUpperCase()
      : target.accountStatus === 'ACTIVE'
        ? 'INACTIVE'
        : 'ACTIVE';

    if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(requested)) {
      return res.status(400).json({ success: false, message: 'Invalid accountStatus value' });
    }

    target.accountStatus = requested;
    await target.save();
    await target.populate('assignedOffice', 'name officeCode category');

    await recordAuditLog({
      actor: req.user,
      officeId: target.assignedOffice?._id || req.user.assignedOffice?._id || null,
      action: 'USER_STATUS_UPDATED',
      entityType: 'User',
      entityId: target._id,
      summary: `Admin ${req.user.email} set ${target.email} status to ${requested}`,
    });

    res.status(200).json({
      success: true,
      message: `User account status set to ${requested}`,
      data: target.toJSON(),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/office/users/:userId
 * Deletes a user account cleanly while preserving anonymous audit & token records.
 */
export async function deleteAdminUser(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const target = await User.findById(userId).select(SAFE_USER_SELECT);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (!isUserAccessibleByAdmin(target, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to delete this user',
      });
    }

    if (String(target._id) === String(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own currently signed-in account',
      });
    }

    await Promise.all([
      Token.updateMany({ user: target._id }, { $set: { user: null } }),
      Staff.deleteMany({ user: target._id }),
      Otp.deleteMany({ email: target.email }),
      User.findByIdAndDelete(target._id),
    ]);

    await recordAuditLog({
      actor: req.user,
      officeId: target.assignedOffice || req.user.assignedOffice?._id || null,
      action: 'USER_DELETED',
      entityType: 'User',
      entityId: target._id,
      summary: `Admin ${req.user.email} deleted user ${target.email}`,
    });

    res.status(200).json({
      success: true,
      message: 'User deleted successfully',
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/users/:userId/tokens
 * Fetches a user's profile and full token booking history.
 */
export async function getAdminUserTokens(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const target = await User.findById(userId)
      .select(SAFE_USER_SELECT)
      .populate('assignedOffice', 'name officeCode category');

    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (!isUserAccessibleByAdmin(target, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to inspect this user',
      });
    }

    const tokens = await Token.find({ user: target._id })
      .populate('business', 'name officeCode category address city')
      .populate('service', 'name prefix')
      .sort({ joinedAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json({
      success: true,
      data: {
        user: target.toJSON(),
        tokens,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/ai-intelligence
 * Returns office-scoped AI Queue Intelligence insights (predictions, optimization, peaks, anomalies).
 */
export async function getOfficeAiIntelligence(req, res, next) {
  try {
    const officeId = await getEffectiveOfficeId(req);
    if (!officeId) {
      return res.status(404).json({ success: false, message: 'Office not found.' });
    }
    const intelligence = await getQueueIntelligence(officeId);
    if (!intelligence) {
      return res.status(404).json({ success: false, message: 'AI intelligence could not be computed for office.' });
    }
    res.status(200).json({
      success: true,
      data: intelligence,
    });
  } catch (error) {
    next(error);
  }
}
