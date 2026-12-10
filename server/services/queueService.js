import crypto from 'crypto';
import mongoose from 'mongoose';
import Queue from '../models/Queue.js';
import Token from '../models/Token.js';
import User from '../models/User.js';
import Counter from '../models/Counter.js';
import Notification from '../models/Notification.js';
import ServiceHistory from '../models/ServiceHistory.js';
import { calculateWaitTimePrediction } from './predictionService.js';
import { recordAuditLog } from './auditService.js';
import { triggerTokenEmailEvent } from './emailService.js';
import {
  schedulePostBookingVoiceCall,
  scheduleApproachingVoiceCall,
} from './voiceCallScheduler.js';
import {
  broadcastQueueUpdate,
  broadcastBusinessUpdate,
  sendUserNotification,
  broadcastTokenAlert,
  broadcastTokenUpdate,
  broadcastTokensBatchUpdate,
  emitTokenEvent,
} from './socketService.js';
import { buildTokenUrl } from '../utils/urlHelper.js';

/**
 * Concurrency-Safe Atomic Queue Booking & Lifecycle Manager
 */

const STATUS_MAP = {
  waiting: 'waiting',
  WAITING: 'waiting',
  calling: 'calling',
  CALLED: 'calling',
  called: 'calling',
  serving: 'serving',
  SERVING: 'serving',
  completed: 'completed',
  COMPLETED: 'completed',
  skipped: 'skipped',
  SKIPPED: 'skipped',
  cancelled: 'cancelled',
  CANCELLED: 'cancelled',
};

export function normalizeTokenStatus(status) {
  if (!status) return null;
  return STATUS_MAP[String(status).trim()] || null;
}

export const VALID_TRANSITIONS = {
  waiting: ['calling', 'serving', 'cancelled', 'skipped'],
  calling: ['serving', 'cancelled', 'completed', 'skipped'],
  serving: ['completed', 'cancelled', 'skipped'],
  skipped: ['waiting', 'calling', 'cancelled'],
  completed: [],
  cancelled: [],
};

/**
 * Atomic token allocation
 */
export async function bookToken({
  queueId,
  customerName,
  phone = '',
  customerEmail = '',
  partySize = 1,
  isPriority = false,
  priorityReason = '',
  priorityCategory = 'Regular',
  priorityStatus = null,
  userId = null,
}) {
  // 1. Concurrency-Safe: Atomically increment queue tokenSequence
  const queue = await Queue.findOneAndUpdate(
    { _id: queueId, status: 'active' },
    { $inc: { tokenSequence: 1 } },
    { new: true }
  ).populate('service business');

  if (!queue) {
    throw new Error('Queue is either closed, paused, or does not exist.');
  }

  const service = queue.service;
  const business = queue.business;

  if (!business || business.isActive === false || business.status === 'INACTIVE') {
    throw new Error('This office is currently inactive and not accepting tokens.');
  }

  if (!service || service.isActive === false || service.availability === 'UNAVAILABLE') {
    throw new Error('This service is currently unavailable.');
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const maxDaily = service.tokenConfig?.maxDailyTokens;
  if (maxDaily && maxDaily > 0) {
    const todayCount = await Token.countDocuments({
      service: service._id,
      bookingDate: todayStr,
      status: { $ne: 'cancelled' },
    });
    if (todayCount >= maxDaily) {
      throw new Error(`Daily token limit (${maxDaily}) reached for ${service.name}.`);
    }
  }

  const seqNum = queue.tokenSequence;
  const prefix = service.tokenConfig?.prefix || service.prefix || 'TOK';
  const tokenNumber = `QL-${prefix}-${seqNum}`;

  // 2. Count current waiting tokens in this queue
  const currentWaitingCount = await Token.countDocuments({
    queue: queueId,
    status: { $in: ['waiting', 'calling'] },
  });

  // Priority verification status resolution
  const priorityAllowed = service.tokenConfig?.priorityEnabled !== false;
  const effectivePriority = Boolean(isPriority && priorityAllowed);
  const resolvedPriorityStatus = priorityStatus || (effectivePriority ? 'pending' : 'none');
  const isPriorityVerified = resolvedPriorityStatus === 'verified';
  const priorityApprovedAt = isPriorityVerified ? new Date() : null;

  // 3. AI prediction for initial waiting time
  const prediction = await calculateWaitTimePrediction({
    businessId: business._id,
    serviceId: service._id,
    peopleAhead: currentWaitingCount,
    activeCounters: queue.activeCounters,
    defaultServiceMinutes: service.averageServiceMinutes,
    peakMultiplier: queue.peakMultiplier,
    isPriority: isPriorityVerified,
    partySize,
  });

  // 4. Generate unique cryptographic verification hash & QR payload
  const qrTokenHash = crypto.randomBytes(16).toString('hex');
  const qrCodeData = buildTokenUrl(tokenNumber, qrTokenHash);

  // Resolve customer email from explicit input or registered User record
  let resolvedEmail = customerEmail ? String(customerEmail).trim().toLowerCase() : '';
  if (!resolvedEmail && userId) {
    const userDoc = await User.findById(userId).select('email').lean();
    if (userDoc?.email) resolvedEmail = userDoc.email.trim().toLowerCase();
  }

  // 5. Persist Token record
  const token = await Token.create({
    tokenNumber,
    sequenceNumber: seqNum,
    queue: queue._id,
    business: business._id,
    service: service._id,
    user: userId,
    customerName,
    phone,
    customerEmail: resolvedEmail,
    partySize,
    isPriority: isPriorityVerified,
    priorityReason: effectivePriority ? priorityReason : '',
    priorityCategory: effectivePriority ? (priorityCategory || priorityReason || 'Priority') : 'Regular',
    priorityStatus: resolvedPriorityStatus,
    priorityApprovedAt,
    status: 'waiting',
    bookingDate: todayStr,
    position: currentWaitingCount + 1,
    peopleAhead: currentWaitingCount,
    estimatedWaitMinutes: prediction.estimatedMins,
    predictionMeta: {
      minEstimatedMins: prediction.minEstimatedMins ?? prediction.estimatedMins,
      maxEstimatedMins: prediction.maxEstimatedMins ?? prediction.estimatedMins,
      expectedServiceStartTime: prediction.expectedServiceStartTime || '',
      predictedQueueDelayMins: prediction.predictedQueueDelayMins ?? 0,
      confidenceScore: prediction.confidenceScore ?? 80,
      predictionMethod: prediction.predictionMethod || 'Configured Service Baseline',
      sampleSize: prediction.sampleSize || 0,
      isDataDriven: Boolean(prediction.isDataDriven),
    },
    qrCodeData,
    qrTokenHash,
    joinedAt: new Date(),
  });

  // 6. Generate Notification record
  if (userId) {
    const notif = await Notification.create({
      user: userId,
      token: token._id,
      business: business._id,
      type: 'TOKEN_CREATED',
      title: 'Token Generated!',
      message: `Token ${tokenNumber} booked for ${business.name} (${service.name}). Position #${currentWaitingCount + 1}.`,
    });
    sendUserNotification(userId.toString(), notif);
  }

  // 7. Audit log
  await recordAuditLog({
    actor: userId ? { _id: userId, name: customerName, role: 'CUSTOMER' } : null,
    officeId: business._id,
    action: 'TOKEN_CREATED',
    entityType: 'Token',
    entityId: token._id,
    summary: `Token ${tokenNumber} booked for ${service.name} by ${customerName}`,
    details: { tokenNumber, serviceName: service.name, partySize },
  });

  // 8. Real-time updates & non-blocking confirmation email
  await reindexQueuePositions(queueId, { skipApproachingCheck: true });
  const populated = await Token.findById(token._id)
    .populate('business', 'name officeCode category address city')
    .populate('service', 'name prefix averageServiceMinutes')
    .populate('queue', 'name activeCounters');
  broadcastTokenUpdate(populated || token);
  emitTokenEvent('token:created', populated || token);
  triggerTokenEmailEvent(token._id, 'TOKEN_BOOKED');
  setImmediate(() => {
    schedulePostBookingVoiceCall(token._id).catch(() => {});
  });

  return populated || token;
}

/**
 * Re-indexes positions and estimated wait times for all waiting tokens in a queue
 */
export async function reindexQueuePositions(queueId, options = {}) {
  const { skipApproachingCheck = false } = options;
  const queue = await Queue.findById(queueId).populate('service business');
  if (!queue) return;

  const callingTokens = await Token.find({
    queue: queueId,
    status: 'calling',
  }).sort({ calledAt: 1, joinedAt: 1 });

  const verifiedPriorityTokens = await Token.find({
    queue: queueId,
    status: 'waiting',
    isPriority: true,
    priorityStatus: 'verified',
  }).sort({ joinedAt: 1 });

  const regularWaitingTokens = await Token.find({
    queue: queueId,
    status: 'waiting',
    $or: [
      { isPriority: false },
      { priorityStatus: { $ne: 'verified' } },
    ],
  }).sort({ joinedAt: 1 });

  const activeTokens = [...callingTokens, ...verifiedPriorityTokens, ...regularWaitingTokens];

  for (let index = 0; index < activeTokens.length; index++) {
    const t = activeTokens[index];
    const peopleAhead = index;
    const position = index + 1;

    const prediction = await calculateWaitTimePrediction({
      businessId: queue.business._id,
      serviceId: queue.service._id,
      peopleAhead,
      activeCounters: queue.activeCounters,
      defaultServiceMinutes: queue.service.averageServiceMinutes,
      peakMultiplier: queue.peakMultiplier,
      isPriority: Boolean(t.isPriority && t.priorityStatus === 'verified'),
      partySize: t.partySize,
    });

    t.peopleAhead = peopleAhead;
    t.position = position;
    t.estimatedWaitMinutes = prediction.estimatedMins;
    t.predictionMeta = {
      minEstimatedMins: prediction.minEstimatedMins ?? prediction.estimatedMins,
      maxEstimatedMins: prediction.maxEstimatedMins ?? prediction.estimatedMins,
      expectedServiceStartTime: prediction.expectedServiceStartTime || '',
      predictedQueueDelayMins: prediction.predictedQueueDelayMins ?? 0,
      confidenceScore: prediction.confidenceScore ?? 80,
      predictionMethod: prediction.predictionMethod || 'Configured Service Baseline',
      sampleSize: prediction.sampleSize || 0,
      isDataDriven: Boolean(prediction.isDataDriven),
    };
    await t.save();

    // Trigger approaching notification when queue advances and customer is within 2 turns
    if (!skipApproachingCheck && t.status === 'waiting' && peopleAhead >= 1 && peopleAhead <= 2) {
      triggerTokenEmailEvent(t._id, 'TOKEN_APPROACHING');
      setImmediate(() => {
        scheduleApproachingVoiceCall(t._id, peopleAhead).catch(() => {});
      });
    }
  }

  const queueData = {
    queueId: queue._id,
    officeId: queue.business._id,
    activeCounters: queue.activeCounters,
    totalWaiting: activeTokens.length,
    currentServing: queue.currentServingToken,
    updatedAt: new Date(),
  };

  broadcastQueueUpdate(queueId.toString(), queueData, queue.business._id.toString());
  broadcastBusinessUpdate(queue.business._id.toString(), queueData);
  broadcastTokensBatchUpdate(activeTokens, queueId.toString(), queue.business._id.toString());
}

async function finalizeTokenCall(calledToken, queue, { resolvedCounterName, counterId, staffUser }) {
  queue.currentServingToken = calledToken._id;
  await queue.save();

  if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
    await Counter.findByIdAndUpdate(counterId, { currentToken: calledToken._id });
  }

  const counterText = resolvedCounterName ? ` (${resolvedCounterName})` : '';
  const title = 'Your Turn Now';
  const message = `Token ${calledToken.tokenNumber} is now called${counterText}! Please proceed to the service counter immediately.`;

  if (calledToken.user) {
    const notif = await Notification.create({
      user: calledToken.user,
      token: calledToken._id,
      business: queue.business._id,
      type: 'CALLING_NOW',
      title,
      message,
    });
    sendUserNotification(calledToken.user.toString(), notif);
  }

  await recordAuditLog({
    actor: staffUser,
    officeId: queue.business._id,
    action: 'TOKEN_CALLED',
    entityType: 'Token',
    entityId: calledToken._id,
    summary: `Called token ${calledToken.tokenNumber}${counterText}`,
    details: {
      tokenNumber: calledToken.tokenNumber,
      counter: resolvedCounterName,
      queueId: queue._id,
    },
  });

  broadcastTokenAlert(
    calledToken._id.toString(),
    {
      tokenId: calledToken._id,
      tokenNumber: calledToken.tokenNumber,
      status: 'calling',
      assignedCounter: calledToken.assignedCounter,
      title,
      message,
    },
    {
      userId: calledToken.user,
      businessId: queue.business._id,
      queueId: queue._id,
    }
  );

  await reindexQueuePositions(queue._id);
  const populated = await Token.findById(calledToken._id)
    .populate('business', 'name officeCode category address city contactEmail contactPhone contactDetails')
    .populate('service', 'name prefix averageServiceMinutes')
    .populate('queue', 'name activeCounters')
    .populate('assignedStaff', 'name email role');
  broadcastTokenUpdate(populated);
  emitTokenEvent('token:called', populated);
  triggerTokenEmailEvent(populated._id, 'TOKEN_CALLED');
  return populated;
}

/**
 * Call next token in queue with priority scheduling and atomic duplicate guard
 */
export async function callNextToken(queueId, options = {}) {
  const { counterName = '', counterId = null, staffUser = null, doctorName = '' } = options;
  const queue = await Queue.findById(queueId).populate('business service');
  if (!queue) throw new Error('Queue not found');

  let resolvedCounterName = counterName || staffUser?.assignedCounter || '';
  if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
    const counterDoc = await Counter.findById(counterId);
    if (counterDoc) {
      resolvedCounterName = resolvedCounterName || counterDoc.name || `Counter ${counterDoc.counterNumber}`;
    }
  }

  let calledToken = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let candidate = await Token.findOne({
      queue: queueId,
      status: 'waiting',
      isPriority: true,
      priorityStatus: 'verified',
    }).sort({ joinedAt: 1 });

    if (!candidate) {
      candidate = await Token.findOne({
        queue: queueId,
        status: 'waiting',
      }).sort({ joinedAt: 1 });
    }

    if (!candidate) {
      throw new Error('No waiting tokens in queue');
    }

    const updateSet = {
      status: 'calling',
      calledAt: new Date(),
    };
    if (resolvedCounterName) updateSet.assignedCounter = resolvedCounterName;
    if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
      updateSet.assignedCounterId = counterId;
    }
    if (staffUser?._id) {
      updateSet.assignedStaff = staffUser._id;
      updateSet.assignedStaffName = staffUser.name || '';
      if (doctorName || staffUser.name) updateSet.assignedDoctor = doctorName || staffUser.name;
    } else if (doctorName) {
      updateSet.assignedDoctor = doctorName;
    }

    calledToken = await Token.findOneAndUpdate(
      { _id: candidate._id, status: 'waiting' },
      { $set: updateSet },
      { new: true }
    );

    if (calledToken) break;
  }

  if (!calledToken) {
    throw new Error('Could not claim next token; queue state changed concurrently.');
  }

  return finalizeTokenCall(calledToken, queue, { resolvedCounterName, counterId, staffUser });
}

/**
 * Call a specific waiting token directly (atomic duplicate-call protection)
 */
export async function callSpecificToken(tokenId, options = {}) {
  const { counterName = '', counterId = null, staffUser = null, doctorName = '' } = options;
  const query = mongoose.Types.ObjectId.isValid(tokenId)
    ? { _id: tokenId }
    : { tokenNumber: String(tokenId).toUpperCase() };

  const existing = await Token.findOne(query);
  if (!existing) throw new Error('Token not found');
  if (existing.status !== 'waiting') {
    throw new Error(`Cannot call token in "${existing.status}" status. Only WAITING tokens can be called.`);
  }

  const queue = await Queue.findById(existing.queue).populate('business service');
  if (!queue) throw new Error('Queue not found');

  let resolvedCounterName = counterName || staffUser?.assignedCounter || '';
  if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
    const counterDoc = await Counter.findById(counterId);
    if (counterDoc) {
      resolvedCounterName = resolvedCounterName || counterDoc.name || `Counter ${counterDoc.counterNumber}`;
    }
  }

  const updateSet = {
    status: 'calling',
    calledAt: new Date(),
  };
  if (resolvedCounterName) updateSet.assignedCounter = resolvedCounterName;
  if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
    updateSet.assignedCounterId = counterId;
  }
  if (staffUser?._id) {
    updateSet.assignedStaff = staffUser._id;
    updateSet.assignedStaffName = staffUser.name || '';
    if (doctorName || staffUser.name) updateSet.assignedDoctor = doctorName || staffUser.name;
  } else if (doctorName) {
    updateSet.assignedDoctor = doctorName;
  }

  const calledToken = await Token.findOneAndUpdate(
    { _id: existing._id, status: 'waiting' },
    { $set: updateSet },
    { new: true }
  );

  if (!calledToken) {
    throw new Error('Token was already called or processed by another operator.');
  }

  return finalizeTokenCall(calledToken, queue, { resolvedCounterName, counterId, staffUser });
}

/**
 * Recall a currently called token
 */
export async function recallToken(tokenId, options = {}) {
  const { actor = null, counterName = '' } = options;
  const query = mongoose.Types.ObjectId.isValid(tokenId)
    ? { _id: tokenId }
    : { tokenNumber: String(tokenId).toUpperCase() };

  const token = await Token.findOne(query).populate('queue business service');
  if (!token) throw new Error('Token not found');

  if (token.status !== 'calling') {
    throw new Error(`Only tokens in CALLED status can be recalled (current status: "${token.status}").`);
  }

  token.recallCount = (token.recallCount || 0) + 1;
  token.lastRecalledAt = new Date();
  if (counterName) token.assignedCounter = counterName;
  if (actor?._id && !token.assignedStaff) {
    token.assignedStaff = actor._id;
    token.assignedStaffName = actor.name || '';
  }
  await token.save();

  const counterText = token.assignedCounter ? ` to ${token.assignedCounter}` : '';
  const title = 'Token Recalled';
  const message = `Final call for Token ${token.tokenNumber}! Please proceed${counterText} immediately.`;

  if (token.user) {
    const notif = await Notification.create({
      user: token.user,
      token: token._id,
      business: token.business._id,
      type: 'TOKEN_RECALLED',
      title,
      message,
    });
    sendUserNotification(token.user.toString(), notif);
  }

  await recordAuditLog({
    actor,
    officeId: token.business._id,
    action: 'TOKEN_RECALLED',
    entityType: 'Token',
    entityId: token._id,
    summary: `Recalled token ${token.tokenNumber} (recall #${token.recallCount})`,
    details: { tokenNumber: token.tokenNumber, recallCount: token.recallCount },
  });

  broadcastTokenAlert(
    token._id.toString(),
    {
      tokenId: token._id,
      tokenNumber: token.tokenNumber,
      status: 'calling',
      recallCount: token.recallCount,
      assignedCounter: token.assignedCounter,
      title,
      message,
    },
    {
      userId: token.user,
      businessId: token.business._id,
      queueId: token.queue._id,
    }
  );
  broadcastTokenUpdate(token);
  triggerTokenEmailEvent(token._id, 'TOKEN_RECALLED', { recallCount: token.recallCount });
  return token;
}

/**
 * Update token status with atomic duplicate-processing protection & valid state transitions
 */
export async function updateTokenStatus(tokenId, rawNewStatus, options = {}) {
  const { actor = null, counterName = '', counterId = null, notes = '' } = options;
  const newStatus = normalizeTokenStatus(rawNewStatus);
  if (!newStatus) {
    throw new Error(`Unsupported token status: "${rawNewStatus}"`);
  }

  const query = mongoose.Types.ObjectId.isValid(tokenId)
    ? { _id: tokenId }
    : { tokenNumber: String(tokenId).toUpperCase() };

  const existingToken = await Token.findOne(query).populate('queue business service');
  if (!existingToken) throw new Error('Token not found');

  const currentStatus = normalizeTokenStatus(existingToken.status) || existingToken.status;
  if (currentStatus === newStatus) {
    throw new Error(`Token ${existingToken.tokenNumber} is already in "${newStatus}" status.`);
  }

  if (!VALID_TRANSITIONS[currentStatus]?.includes(newStatus)) {
    throw new Error(
      `Invalid token state transition from "${currentStatus}" to "${newStatus}"`
    );
  }

  const now = new Date();
  const updateFields = { status: newStatus };

  if (counterName) updateFields.assignedCounter = counterName;
  else if (actor?.assignedCounter && !existingToken.assignedCounter) {
    updateFields.assignedCounter = actor.assignedCounter;
  }

  if (counterId && mongoose.Types.ObjectId.isValid(counterId)) {
    updateFields.assignedCounterId = counterId;
  }
  if (actor?._id) {
    updateFields.assignedStaff = actor._id;
    updateFields.assignedStaffName = actor.name || '';
  }
  if (notes) updateFields.notes = notes;

  if (newStatus === 'calling') {
    updateFields.calledAt = now;
  } else if (newStatus === 'waiting') {
    updateFields.joinedAt = now;
  } else if (newStatus === 'skipped') {
    updateFields.skippedAt = now;
  } else if (newStatus === 'serving') {
    updateFields.serviceStartedAt = now;
    if (!existingToken.calledAt) updateFields.calledAt = now;
  } else if (newStatus === 'completed') {
    updateFields.completedAt = now;
  } else if (newStatus === 'cancelled') {
    updateFields.cancelledAt = now;
  }

  // Atomic check-and-set on existing status to prevent concurrent duplicate processing
  const token = await Token.findOneAndUpdate(
    { _id: existingToken._id, status: existingToken.status },
    { $set: updateFields },
    { new: true }
  ).populate('queue business service assignedStaff');

  if (!token) {
    throw new Error('Token status was modified concurrently by another operator. Please refresh.');
  }

  // Sync Counter currentToken
  const effectiveCounterId = counterId || token.assignedCounterId;
  if (newStatus === 'serving' && effectiveCounterId && mongoose.Types.ObjectId.isValid(effectiveCounterId)) {
    await Counter.findByIdAndUpdate(effectiveCounterId, { currentToken: token._id });
  } else if (['completed', 'skipped', 'cancelled'].includes(newStatus) && effectiveCounterId) {
    await Counter.updateMany({ currentToken: token._id }, { $set: { currentToken: null } });
  }

  // Record ServiceHistory & Notifications
  if (newStatus === 'calling') {
    await Queue.findByIdAndUpdate(token.queue._id, { currentServingToken: token._id });
    if (token.user) {
      const notif = await Notification.create({
        user: token.user,
        token: token._id,
        business: token.business._id,
        type: 'CALLING_NOW',
        title: 'Your Turn Now',
        message: `Token ${token.tokenNumber} is now called!${token.assignedCounter ? ` Please go to ${token.assignedCounter}.` : ''}`,
      });
      sendUserNotification(token.user.toString(), notif);
    }
  } else if (newStatus === 'serving') {
    await Queue.findByIdAndUpdate(token.queue._id, { currentServingToken: token._id });
    if (token.user) {
      const notif = await Notification.create({
        user: token.user,
        token: token._id,
        business: token.business._id,
        type: 'SERVING_NOW',
        title: 'Service Started',
        message: `Your token ${token.tokenNumber} is now being served${token.assignedCounter ? ` at ${token.assignedCounter}` : ''}.`,
      });
      sendUserNotification(token.user.toString(), notif);
    }
  } else if (newStatus === 'completed') {
    const waitDurationMins = Math.max(
      1,
      Math.round(((token.serviceStartedAt || now) - token.joinedAt) / 60000)
    );
    const serviceDurationMins = Math.max(
      1,
      Math.round((now - (token.serviceStartedAt || token.calledAt || now)) / 60000)
    );

    await ServiceHistory.create({
      token: token._id,
      business: token.business._id,
      service: token.service._id,
      queue: token.queue._id,
      tokenNumber: token.tokenNumber,
      customerName: token.customerName,
      assignedCounter: token.assignedCounter || '',
      assignedStaff: token.assignedStaff?._id || token.assignedStaff || null,
      waitDurationMins,
      serviceDurationMins,
      date: now,
      hourOfDay: now.getHours(),
      dayOfWeek: now.getDay(),
      status: 'completed',
    });

    if (token.user) {
      const notif = await Notification.create({
        user: token.user,
        token: token._id,
        business: token.business._id,
        type: 'TOKEN_COMPLETED',
        title: 'Service Completed',
        message: `Your service for Token ${token.tokenNumber} is marked completed. Thank you for using QueueLess!`,
      });
      sendUserNotification(token.user.toString(), notif);
    }
  } else if (newStatus === 'skipped') {
    const waitDurationMins = Math.max(
      1,
      Math.round((now - token.joinedAt) / 60000)
    );
    await ServiceHistory.create({
      token: token._id,
      business: token.business._id,
      service: token.service._id,
      queue: token.queue._id,
      tokenNumber: token.tokenNumber,
      customerName: token.customerName,
      assignedCounter: token.assignedCounter || '',
      assignedStaff: token.assignedStaff?._id || token.assignedStaff || null,
      waitDurationMins,
      serviceDurationMins: 0,
      date: now,
      hourOfDay: now.getHours(),
      dayOfWeek: now.getDay(),
      status: 'skipped',
    });

    if (token.user) {
      const notif = await Notification.create({
        user: token.user,
        token: token._id,
        business: token.business._id,
        type: 'TOKEN_SKIPPED',
        title: 'Token Skipped',
        message: `Token ${token.tokenNumber} was skipped at the counter. Please contact the office desk if you have arrived.`,
      });
      sendUserNotification(token.user.toString(), notif);
    }
  } else if (newStatus === 'cancelled') {
    if (token.user) {
      const notif = await Notification.create({
        user: token.user,
        token: token._id,
        business: token.business._id,
        type: 'TOKEN_CANCELLED',
        title: 'Token Cancelled',
        message: `Token ${token.tokenNumber} has been cancelled.`,
      });
      sendUserNotification(token.user.toString(), notif);
    }
  }

  await recordAuditLog({
    actor,
    officeId: token.business._id,
    action: `TOKEN_${newStatus.toUpperCase()}`,
    entityType: 'Token',
    entityId: token._id,
    summary: `Token ${token.tokenNumber} transitioned from ${currentStatus} to ${newStatus}`,
    details: {
      tokenNumber: token.tokenNumber,
      previousStatus: currentStatus,
      newStatus,
      counter: token.assignedCounter,
    },
  });

  await reindexQueuePositions(token.queue._id);

  broadcastTokenAlert(
    token._id.toString(),
    {
      tokenId: token._id,
      tokenNumber: token.tokenNumber,
      status: newStatus,
      assignedCounter: token.assignedCounter,
    },
    {
      userId: token.user,
      businessId: token.business._id,
      queueId: token.queue._id,
    }
  );
  broadcastTokenUpdate(token);

  if (newStatus === 'calling') {
    emitTokenEvent('token:called', token);
    triggerTokenEmailEvent(token._id, 'TOKEN_CALLED');
  } else if (newStatus === 'serving') {
    emitTokenEvent('token:serving', token);
    if (String(process.env.EMAIL_ON_SERVING || '').toLowerCase() === 'true') {
      triggerTokenEmailEvent(token._id, 'TOKEN_SERVING');
    }
  } else if (newStatus === 'skipped') {
    await Queue.updateOne({ _id: token.queue._id, currentServingToken: token._id }, { $set: { currentServingToken: null } });
    emitTokenEvent('token:skipped', token);
    triggerTokenEmailEvent(token._id, 'TOKEN_SKIPPED');
  } else if (newStatus === 'completed') {
    await Queue.updateOne({ _id: token.queue._id, currentServingToken: token._id }, { $set: { currentServingToken: null } });
    emitTokenEvent('token:completed', token);
    triggerTokenEmailEvent(token._id, 'TOKEN_COMPLETED');
  } else if (newStatus === 'cancelled') {
    await Queue.updateOne({ _id: token.queue._id, currentServingToken: token._id }, { $set: { currentServingToken: null } });
    emitTokenEvent('token:cancelled', token);
    triggerTokenEmailEvent(token._id, 'TOKEN_CANCELLED');
  }

  return token;
}

/**
 * Push back token in queue (e.g. +10 mins delay requested by user)
 */
export async function pushBackToken(tokenId, minutesDelay = 10) {
  const query = mongoose.Types.ObjectId.isValid(tokenId)
    ? { _id: tokenId }
    : { tokenNumber: String(tokenId).toUpperCase() };
  const token = await Token.findOne(query);
  if (!token) throw new Error('Token not found');
  if (token.status !== 'waiting') throw new Error('Only waiting tokens can be pushed back');

  token.joinedAt = new Date(token.joinedAt.getTime() + minutesDelay * 60000);
  await token.save();

  await reindexQueuePositions(token.queue);
  broadcastTokenUpdate(token);
  return token;
}

/**
 * Review priority verification request (Approve or Reject with reason)
 */
export async function reviewPriorityToken(tokenId, { action, reason = '', reviewedBy = null }) {
  const query = mongoose.Types.ObjectId.isValid(tokenId)
    ? { _id: tokenId }
    : { tokenNumber: String(tokenId).toUpperCase() };
  const token = await Token.findOne(query).populate('queue business service user');
  if (!token) throw new Error('Token not found');

  if (action === 'approve') {
    token.priorityStatus = 'verified';
    token.isPriority = true;
    token.priorityApprovedAt = new Date();
    token.priorityReviewedBy = reviewedBy;
    token.priorityReviewNote = reason || 'Priority verified by staff desk';
  } else if (action === 'reject') {
    token.priorityStatus = 'rejected';
    token.isPriority = false;
    token.priorityReviewedBy = reviewedBy;
    token.priorityReviewNote = reason || 'Documentation verification declined';
  } else {
    throw new Error('Invalid priority review action. Must be "approve" or "reject"');
  }

  await token.save();

  if (token.user) {
    const notif = await Notification.create({
      user: token.user._id || token.user,
      token: token._id,
      business: token.business._id || token.business,
      type: action === 'approve' ? 'PRIORITY_APPROVED' : 'PRIORITY_REJECTED',
      title: action === 'approve' ? 'Priority Queue Approved' : 'Priority Request Declined',
      message: action === 'approve'
        ? `Your priority request for Token ${token.tokenNumber} has been approved. You have been advanced in the queue.`
        : `Your priority request for Token ${token.tokenNumber} was declined (${token.priorityReviewNote}). You remain in the regular queue.`,
    });
    sendUserNotification(token.user._id ? token.user._id.toString() : token.user.toString(), notif);
  }

  if (token.queue) {
    await reindexQueuePositions(token.queue._id || token.queue);
  }

  broadcastTokenAlert(
    token._id.toString(),
    {
      tokenId: token._id,
      tokenNumber: token.tokenNumber,
      isPriority: token.isPriority,
      priorityStatus: token.priorityStatus,
      status: token.status,
    },
    {
      userId: token.user?._id || token.user,
      businessId: token.business?._id || token.business,
      queueId: token.queue?._id || token.queue,
    }
  );
  broadcastTokenUpdate(token);

  return token;
}
