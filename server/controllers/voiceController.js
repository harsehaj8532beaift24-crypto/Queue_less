import mongoose from 'mongoose';
import Business from '../models/Business.js';
import Token from '../models/Token.js';
import VoiceCall from '../models/VoiceCall.js';
import Service from '../models/Service.js';
import { normalizeRole, ROLES } from '../utils/roles.js';
import { recordAuditLog } from '../services/auditService.js';
import { maskPhoneNumber, getSmsProviderConfig } from '../services/phoneVerificationService.js';
import { getTelephonyConfig, isTelephonyReady, validateTwilioWebhookRequest } from '../services/telephonyService.js';
import {
  initiateVoiceCallForToken,
  retryVoiceCallById,
  handleProviderStatusEvent,
  handleVoiceInteractionWebhook,
  sendBookingSmsReminder,
  sanitizeVoiceCallForClient,
} from '../services/voiceCallService.js';

function resolveTargetOfficeId(req) {
  if (req.scopedOfficeId) return new mongoose.Types.ObjectId(req.scopedOfficeId);
  const raw = req.query.officeId || req.body?.officeId;
  if (raw && mongoose.Types.ObjectId.isValid(raw)) return new mongoose.Types.ObjectId(raw);
  return null;
}

async function computeOfficeVoiceStatistics(officeId) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [callStatsAgg, arrivalStatsAgg] = await Promise.all([
    VoiceCall.aggregate([
      { $match: { officeId } },
      {
        $group: {
          _id: null,
          totalCalls: { $sum: 1 },
          callsCompleted: { $sum: { $cond: [{ $eq: ['$callStatus', 'COMPLETED'] }, 1, 0] } },
          callsUnanswered: { $sum: { $cond: [{ $in: ['$callStatus', ['NO_ANSWER', 'BUSY']] }, 1, 0] } },
          callsFailed: { $sum: { $cond: [{ $eq: ['$callStatus', 'FAILED'] }, 1, 0] } },
          callsInProgress: {
            $sum: {
              $cond: [
                { $in: ['$callStatus', ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS']] },
                1,
                0,
              ],
            },
          },
          callsToday: { $sum: { $cond: [{ $gte: ['$createdAt', startOfToday] }, 1, 0] } },
          confirmedViaCall: { $sum: { $cond: [{ $eq: ['$arrivalConfirmation', 'CONFIRMED'] }, 1, 0] } },
          runningLateViaCall: { $sum: { $cond: [{ $eq: ['$arrivalConfirmation', 'RUNNING_LATE'] }, 1, 0] } },
          cancellationRequested: {
            $sum: {
              $cond: [
                { $in: ['$detectedIntent', ['CANCEL_REQUEST', 'CANCEL_CONFIRMED', 'UNABLE_TO_ATTEND']] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Token.aggregate([
      { $match: { business: officeId } },
      {
        $group: {
          _id: null,
          confirmedArrival: { $sum: { $cond: [{ $eq: ['$arrivalConfirmation', 'CONFIRMED'] }, 1, 0] } },
          runningLate: { $sum: { $cond: [{ $eq: ['$arrivalConfirmation', 'RUNNING_LATE'] }, 1, 0] } },
          unableToAttend: { $sum: { $cond: [{ $eq: ['$arrivalConfirmation', 'UNABLE_TO_ATTEND'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const c = callStatsAgg[0] || {};
  const t = arrivalStatsAgg[0] || {};

  return {
    totalCalls: c.totalCalls || 0,
    callsCompleted: c.callsCompleted || 0,
    callsUnanswered: c.callsUnanswered || 0,
    callsFailed: c.callsFailed || 0,
    callsInProgress: c.callsInProgress || 0,
    callsToday: c.callsToday || 0,
    confirmedArrival: Math.max(c.confirmedViaCall || 0, t.confirmedArrival || 0),
    runningLate: Math.max(c.runningLateViaCall || 0, t.runningLate || 0),
    cancellationRequested: c.cancellationRequested || t.unableToAttend || 0,
  };
}

function evaluateUiEligibility(tok, activeTokenCallIds, telephonyReady) {
  const user = tok.user;
  if (!['waiting', 'calling'].includes(tok.status)) {
    return { eligible: false, reason: `Token status is ${tok.status}` };
  }
  if (!user) {
    return { eligible: false, reason: 'Guest token (no registered customer account)' };
  }
  if (!user.phoneNumber) {
    return { eligible: false, reason: 'Customer has not added a mobile number' };
  }
  if (!user.phoneVerified) {
    return { eligible: false, reason: 'Customer mobile number is not OTP-verified' };
  }
  if (!user.voiceReminderConsent || user.voiceReminderOptOutAt) {
    return { eligible: false, reason: 'Customer has not consented or opted out of AI calls' };
  }
  if (activeTokenCallIds.has(tok._id.toString())) {
    return { eligible: false, reason: 'An active call is already in progress for this token' };
  }
  if (!telephonyReady) {
    return { eligible: false, reason: 'Twilio Voice credentials / webhook URL not configured on server' };
  }
  return { eligible: true, reason: '' };
}

/**
 * GET /api/office/voice-calls
 * Lists eligible bookings, call history, statistics, and voice settings for the scoped office.
 */
export async function getOfficeVoiceCalls(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const { filter = 'today', serviceId = '', search = '' } = req.query;
    const todayStr = new Date().toISOString().slice(0, 10);

    const office = await Business.findById(officeId)
      .select('name officeCode address city state pincode voiceCallSettings')
      .lean();
    if (!office) return res.status(404).json({ success: false, message: 'Office not found.' });

    const tokenQuery = { business: officeId };
    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) {
      tokenQuery.service = serviceId;
    }

    if (filter === 'today') {
      tokenQuery.bookingDate = todayStr;
    } else if (filter === 'upcoming') {
      tokenQuery.status = { $in: ['waiting', 'calling'] };
    } else if (filter === 'completed') {
      tokenQuery.status = 'completed';
    } else if (filter === 'pending_calls') {
      tokenQuery.status = { $in: ['waiting', 'calling'] };
      tokenQuery.lastVoiceCall = null;
    } else if (filter === 'unanswered') {
      tokenQuery.lastCallStatus = { $in: ['NO_ANSWER', 'BUSY', 'FAILED'] };
    } else if (filter === 'confirmed_arrival') {
      tokenQuery.arrivalConfirmation = 'CONFIRMED';
    } else if (filter === 'running_late') {
      tokenQuery.arrivalConfirmation = 'RUNNING_LATE';
    }

    if (search && search.trim()) {
      const q = search.trim();
      const matchingUsers = await Token.db
        .model('User')
        .find({
          $or: [
            { name: { $regex: q, $options: 'i' } },
            { phoneNumber: { $regex: q, $options: 'i' } },
          ],
        })
        .select('_id')
        .lean();
      const matchedUserIds = matchingUsers.map((u) => u._id);
      tokenQuery.$or = [
        { tokenNumber: { $regex: q, $options: 'i' } },
        { customerName: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
        ...(matchedUserIds.length ? [{ user: { $in: matchedUserIds } }] : []),
      ];
    }

    const [tokens, calls, statistics, departments] = await Promise.all([
      Token.find(tokenQuery)
        .populate('user', 'name email phoneNumber phoneCountryCode phoneVerified phoneVerifiedAt voiceReminderConsent voiceReminderOptOutAt')
        .populate('service', 'name prefix averageServiceMinutes')
        .populate('assignedStaff', 'name specialization')
        .populate('assignedCounterId', 'name counterNumber')
        .populate('lastVoiceCall', 'callId callStatus callStartTime callEndTime duration detectedIntent arrivalConfirmation callOutcome')
        .sort({ joinedAt: -1 })
        .limit(120)
        .lean(),
      VoiceCall.find({ officeId })
        .populate('tokenId', 'tokenNumber bookingDate status position peopleAhead')
        .populate('customerId', 'name email phoneVerified')
        .populate('callInitiatedBy', 'name role')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      computeOfficeVoiceStatistics(officeId),
      Service.find({ business: officeId }).select('name prefix').sort({ name: 1 }).lean(),
    ]);

    const activeTokenCallIds = new Set(
      calls
        .filter((c) => ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS'].includes(c.callStatus))
        .map((c) => String(c.tokenId?._id || c.tokenId))
    );

    const telephonyCfg = getTelephonyConfig();
    const smsCfg = getSmsProviderConfig();
    const telephonyReady = isTelephonyReady();

    const formattedBookings = tokens.map((tok) => {
      const eligibility = evaluateUiEligibility(tok, activeTokenCallIds, telephonyReady);
      const registeredPhone = tok.user?.phoneNumber || '';
      return {
        _id: tok._id,
        tokenNumber: tok.tokenNumber,
        customerName: tok.customerName || tok.user?.name || 'Customer',
        registeredPhoneMasked: maskPhoneNumber(registeredPhone),
        hasRegisteredPhone: Boolean(registeredPhone),
        phoneVerified: Boolean(tok.user?.phoneVerified),
        voiceReminderConsent: Boolean(tok.user?.voiceReminderConsent && !tok.user?.voiceReminderOptOutAt),
        bookingDate: tok.bookingDate,
        bookingTime: new Date(tok.joinedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        officeName: office.name,
        departmentName: tok.service?.name || 'Service',
        serviceName: tok.service?.name || 'Service',
        assignedDoctorOrStaff: tok.assignedDoctor || tok.assignedStaffName || tok.assignedStaff?.name || '-',
        counterName: tok.assignedCounterId?.name || tok.assignedCounter || '-',
        position: tok.position,
        peopleAhead: tok.peopleAhead,
        estimatedWaitMinutes: tok.estimatedWaitMinutes,
        status: tok.status,
        arrivalConfirmation: tok.arrivalConfirmation || 'PENDING',
        expectedDelayMinutes: tok.expectedDelayMinutes ?? null,
        lastCallStatus: tok.lastCallStatus || tok.lastVoiceCall?.callStatus || '',
        lastCallAt: tok.lastCallAt || tok.lastVoiceCall?.callStartTime || null,
        lastVoiceCallId: tok.lastVoiceCall?._id || null,
        callEligible: eligibility.eligible,
        eligibilityReason: eligibility.reason,
        smsEligible: Boolean(tok.user?.phoneVerified && smsCfg.configured),
      };
    });

    res.status(200).json({
      success: true,
      data: {
        office,
        statistics,
        bookings: formattedBookings,
        calls: calls.map(sanitizeVoiceCallForClient),
        departments,
        voiceSettings: office.voiceCallSettings || {},
        providerStatus: {
          telephonyProvider: 'twilio',
          telephonyConfigured: telephonyReady,
          hasTwilioCredentials: telephonyCfg.hasCredentials,
          hasWebhookBaseUrl: Boolean(telephonyCfg.webhookBaseUrl),
          isHttpsWebhook: telephonyCfg.isHttpsWebhook,
          smsConfigured: smsCfg.configured,
          smsProvider: smsCfg.provider || '',
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/voice-calls/statistics
 */
export async function getOfficeVoiceCallStatistics(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });
    const stats = await computeOfficeVoiceStatistics(officeId);
    res.status(200).json({ success: true, data: stats });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/voice-calls/:id
 */
export async function getOfficeVoiceCallById(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    const { id } = req.params;
    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { callId: id };
    const call = await VoiceCall.findOne(query)
      .populate('tokenId', 'tokenNumber bookingDate status position peopleAhead estimatedWaitMinutes assignedCounter assignedDoctor assignedStaffName arrivalConfirmation expectedDelayMinutes')
      .populate('customerId', 'name email phoneVerified voiceReminderConsent')
      .populate('officeId', 'name officeCode address city')
      .populate('callInitiatedBy', 'name email role')
      .lean();

    if (!call) return res.status(404).json({ success: false, message: 'Voice call record not found.' });
    if (
      normalizeRole(req.user.role) !== ROLES.SUPER_ADMIN &&
      String(call.officeId?._id || call.officeId) !== String(officeId)
    ) {
      return res.status(403).json({ success: false, message: 'Access denied to another office call.' });
    }

    res.status(200).json({ success: true, data: sanitizeVoiceCallForClient(call) });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/office/voice-calls/:id/transcript
 */
export async function getOfficeVoiceCallTranscript(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    const { id } = req.params;
    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { callId: id };
    const call = await VoiceCall.findOne(query)
      .select('callId officeId tokenId customerId callStatus detectedIntent arrivalConfirmation expectedDelayMinutes conversationTranscript createdAt')
      .lean();

    if (!call) return res.status(404).json({ success: false, message: 'Voice call record not found.' });
    if (normalizeRole(req.user.role) !== ROLES.SUPER_ADMIN && String(call.officeId) !== String(officeId)) {
      return res.status(403).json({ success: false, message: 'Access denied to another office transcript.' });
    }

    res.status(200).json({
      success: true,
      data: {
        callId: call.callId,
        callStatus: call.callStatus,
        detectedIntent: call.detectedIntent,
        arrivalConfirmation: call.arrivalConfirmation,
        expectedDelayMinutes: call.expectedDelayMinutes,
        transcript: call.conversationTranscript || [],
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/voice-calls/:tokenId/initiate
 */
export async function initiateOfficeVoiceCall(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    const { tokenId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(tokenId)) {
      return res.status(400).json({ success: false, message: 'Invalid booking token ID.' });
    }

    // Security guarantee: phone destination is NEVER taken from req.body;
    // initiateVoiceCallForToken resolves strictly from MongoDB token.user.phoneNumber.
    const result = await initiateVoiceCallForToken({
      tokenId,
      officeId,
      actor: req.user,
      callType: 'MANUAL',
    });

    return res.status(result.statusCode).json({
      success: result.success,
      ...(result.code ? { code: result.code } : {}),
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/voice-calls/:id/retry
 */
export async function retryOfficeVoiceCall(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid voice call ID.' });
    }

    const result = await retryVoiceCallById({
      callRecordId: id,
      officeId,
      actor: req.user,
    });

    return res.status(result.statusCode).json({
      success: result.success,
      ...(result.code ? { code: result.code } : {}),
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/office/voice-calls/:tokenId/sms
 */
export async function sendOfficeBookingSms(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    const { tokenId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(tokenId)) {
      return res.status(400).json({ success: false, message: 'Invalid token ID.' });
    }

    const result = await sendBookingSmsReminder({
      tokenId,
      officeId,
      actor: req.user,
    });

    return res.status(result.statusCode).json({
      success: result.success,
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/office/voice-calls/settings (OFFICE_ADMIN / HOSPITAL_ADMIN / SUPER_ADMIN)
 */
export async function updateOfficeVoiceSettings(req, res, next) {
  try {
    const officeId = resolveTargetOfficeId(req);
    if (!officeId) return res.status(404).json({ success: false, message: 'Office not found.' });

    const office = await Business.findById(officeId);
    if (!office) return res.status(404).json({ success: false, message: 'Office not found.' });

    const b = req.body || {};
    const cur = office.voiceCallSettings?.toObject ? office.voiceCallSettings.toObject() : (office.voiceCallSettings || {});

    const updated = {
      autoCallAfterBooking: b.autoCallAfterBooking !== undefined ? Boolean(b.autoCallAfterBooking) : Boolean(cur.autoCallAfterBooking),
      autoCallBeforeAppointment: b.autoCallBeforeAppointment !== undefined ? Boolean(b.autoCallBeforeAppointment) : Boolean(cur.autoCallBeforeAppointment),
      autoCallWhenApproaching: b.autoCallWhenApproaching !== undefined ? Boolean(b.autoCallWhenApproaching) : Boolean(cur.autoCallWhenApproaching),
      reminderMinutesBefore: b.reminderMinutesBefore !== undefined ? Math.min(180, Math.max(5, Number(b.reminderMinutesBefore) || 30)) : (cur.reminderMinutesBefore ?? 30),
      approachingPositionThreshold: b.approachingPositionThreshold !== undefined ? Math.min(10, Math.max(1, Number(b.approachingPositionThreshold) || 2)) : (cur.approachingPositionThreshold ?? 2),
      maxRetryAttempts: b.maxRetryAttempts !== undefined ? Math.min(3, Math.max(0, Number(b.maxRetryAttempts) || 0)) : (cur.maxRetryAttempts ?? 2),
      minRetryIntervalMinutes: b.minRetryIntervalMinutes !== undefined ? Math.min(240, Math.max(5, Number(b.minRetryIntervalMinutes) || 30)) : (cur.minRetryIntervalMinutes ?? 30),
      callingHoursStart: /^\d{2}:\d{2}$/.test(String(b.callingHoursStart || '')) ? String(b.callingHoursStart) : (cur.callingHoursStart || '09:00'),
      callingHoursEnd: /^\d{2}:\d{2}$/.test(String(b.callingHoursEnd || '')) ? String(b.callingHoursEnd) : (cur.callingHoursEnd || '20:00'),
      retryOnNoAnswer: b.retryOnNoAnswer !== undefined ? Boolean(b.retryOnNoAnswer) : (cur.retryOnNoAnswer !== false),
      retryOnBusy: b.retryOnBusy !== undefined ? Boolean(b.retryOnBusy) : (cur.retryOnBusy !== false),
      retryOnFailed: b.retryOnFailed !== undefined ? Boolean(b.retryOnFailed) : Boolean(cur.retryOnFailed),
    };

    office.voiceCallSettings = updated;
    await office.save();

    await recordAuditLog({
      actor: req.user,
      officeId: office._id,
      action: 'VOICE_SETTINGS_UPDATED',
      entityType: 'Office',
      entityId: office._id,
      summary: `Updated AI voice reminder settings for "${office.name}"`,
    });

    res.status(200).json({
      success: true,
      message: 'Office AI voice reminder settings saved.',
      data: office.voiceCallSettings,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/voice/webhook/status
 * Signed Twilio call lifecycle callback.
 */
export async function handleTwilioStatusWebhook(req, res, next) {
  try {
    const sigCheck = validateTwilioWebhookRequest(req);
    if (!sigCheck.valid) {
      return res.status(403).json({
        success: false,
        message: sigCheck.reason || 'Webhook signature verification failed.',
      });
    }

    const callId = req.query.callId || req.body?.callId || '';
    const result = await handleProviderStatusEvent({ callId, body: req.body });
    return res.status(200).json({ success: true, received: true, duplicate: Boolean(result.duplicate) });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/voice/webhook/response
 * Signed Twilio interactive TwiML speech / keypad webhook.
 */
export async function handleTwilioResponseWebhook(req, res, next) {
  try {
    const sigCheck = validateTwilioWebhookRequest(req);
    if (!sigCheck.valid) {
      return res.status(403).json({
        success: false,
        message: sigCheck.reason || 'Webhook signature verification failed.',
      });
    }

    const callId = req.query.callId || req.body?.callId || '';
    const stage = req.query.stage || 'greeting';
    const webhookBaseUrl = getTelephonyConfig().webhookBaseUrl || `${req.protocol}://${req.get('host')}`;

    const twimlXml = await handleVoiceInteractionWebhook({
      callId,
      stage,
      body: req.body,
      webhookBaseUrl,
    });

    res.type('text/xml').status(200).send(twimlXml);
  } catch (error) {
    next(error);
  }
}
