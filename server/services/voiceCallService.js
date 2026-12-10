import VoiceCall from '../models/VoiceCall.js';
import Token from '../models/Token.js';
import User from '../models/User.js';
import Business from '../models/Business.js';
import Notification from '../models/Notification.js';
import { normalizeRole, ROLES } from '../utils/roles.js';
import { recordAuditLog } from './auditService.js';
import { updateTokenStatus } from './queueService.js';
import {
  broadcastTokenUpdate,
  sendUserNotification,
  emitVoiceCallEvent,
} from './socketService.js';
import { maskPhoneNumber, sendSmsMessage, getSmsProviderConfig } from './phoneVerificationService.js';
import {
  getTelephonyConfig,
  isTelephonyReady,
  initiateOutboundCall,
  buildGatherTwiml,
  buildHangupTwiml,
} from './telephonyService.js';
import {
  scrubSensitiveText,
  fetchFreshTokenContext,
  buildRecipientGreetingScript,
  buildBookingAnnouncementScript,
  classifyCustomerIntent,
} from './voiceAgentService.js';

const ACTIVE_CALL_STATUSES = ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS'];

/**
 * Evaluates strictly whether a token is eligible for a real automated outbound AI call.
 * Always resolves phone destination from the registered User associated with token.user.
 */
export async function checkCallEligibility({ tokenId, officeId, actorRole = 'OFFICE_ADMIN' }) {
  const token = await Token.findById(tokenId)
    .populate('business', 'name officeCode address city state pincode voiceCallSettings')
    .populate('service', 'name prefix averageServiceMinutes')
    .lean();

  if (!token) {
    return { eligible: false, statusCode: 404, code: 'TOKEN_NOT_FOUND', message: 'Booking token not found.' };
  }

  const tokenOfficeId = String(token.business?._id || token.business);
  if (normalizeRole(actorRole) !== ROLES.SUPER_ADMIN && String(officeId) !== tokenOfficeId) {
    return {
      eligible: false,
      statusCode: 403,
      code: 'FORBIDDEN_OFFICE_SCOPE',
      message: 'Access denied: token belongs to another office.',
    };
  }

  if (!['waiting', 'calling'].includes(token.status)) {
    return {
      eligible: false,
      statusCode: 400,
      code: 'TOKEN_NOT_ACTIVE',
      message: `Cannot place reminder call for token with status "${token.status}".`,
    };
  }

  if (!token.user) {
    return {
      eligible: false,
      statusCode: 400,
      code: 'NO_REGISTERED_CUSTOMER',
      message: 'This token has no registered customer account associated with it.',
    };
  }

  const customer = await User.findById(token.user)
    .select('name email phoneNumber phoneVerified voiceReminderConsent voiceReminderConsentAt voiceReminderOptOutAt accountStatus')
    .lean();

  if (!customer || customer.accountStatus === 'INACTIVE' || customer.accountStatus === 'SUSPENDED') {
    return {
      eligible: false,
      statusCode: 400,
      code: 'CUSTOMER_INACTIVE',
      message: 'Customer account is unavailable or deactivated.',
    };
  }

  if (!customer.phoneNumber) {
    return {
      eligible: false,
      statusCode: 400,
      code: 'MISSING_PHONE_NUMBER',
      message: 'Customer has not registered a mobile number on their account.',
    };
  }

  if (!customer.phoneVerified) {
    return {
      eligible: false,
      statusCode: 400,
      code: 'PHONE_NOT_VERIFIED',
      message: 'Customer mobile number is not OTP-verified.',
    };
  }

  if (!customer.voiceReminderConsent || customer.voiceReminderOptOutAt) {
    return {
      eligible: false,
      statusCode: 400,
      code: 'CONSENT_REQUIRED',
      message: 'Customer has not enabled or has withdrawn consent for automated AI voice reminders.',
    };
  }

  const existingActive = await VoiceCall.findOne({
    tokenId: token._id,
    callStatus: { $in: ACTIVE_CALL_STATUSES },
  }).lean();

  if (existingActive) {
    return {
      eligible: false,
      statusCode: 409,
      code: 'DUPLICATE_ACTIVE_CALL',
      message: `An active call (${existingActive.callId}) is already in progress for token ${token.tokenNumber}.`,
    };
  }

  if (!isTelephonyReady()) {
    return {
      eligible: false,
      statusCode: 503,
      code: 'TELEPHONY_UNCONFIGURED',
      message:
        'Twilio Programmable Voice is not configured on the server. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, and TWILIO_WEBHOOK_BASE_URL.',
    };
  }

  return {
    eligible: true,
    token,
    customer,
    office: token.business,
  };
}

function sanitizeVoiceCallForClient(callDoc) {
  if (!callDoc) return null;
  const obj = typeof callDoc.toObject === 'function' ? callDoc.toObject() : { ...callDoc };
  return {
    ...obj,
    phoneNumberMasked: maskPhoneNumber(obj.phoneNumber),
    phoneNumber: undefined, // Never expose raw customer number in general broadcasts/lists
  };
}

/**
 * Initiates a real outbound Twilio AI voice call for an eligible booking token.
 */
export async function initiateVoiceCallForToken({
  tokenId,
  officeId,
  actor = null,
  callType = 'MANUAL',
  parentCallId = null,
  retryCount = 0,
}) {
  const actorRole = actor?.role || 'OFFICE_ADMIN';
  const check = await checkCallEligibility({ tokenId, officeId, actorRole });
  if (!check.eligible) {
    return {
      success: false,
      statusCode: check.statusCode,
      code: check.code,
      message: check.message,
    };
  }

  const { token, customer, office } = check;
  const resolvedOfficeId = office._id || office;

  let voiceCall;
  try {
    voiceCall = await VoiceCall.create({
      tokenId: token._id,
      customerId: customer._id,
      officeId: resolvedOfficeId,
      phoneNumber: customer.phoneNumber,
      provider: getTelephonyConfig().provider || 'twilio',
      callStatus: 'QUEUED',
      callInitiatedBy: actor?._id || null,
      callType,
      retryCount,
      parentCallId,
      consentSnapshot: {
        phoneVerified: Boolean(customer.phoneVerified),
        voiceReminderConsent: Boolean(customer.voiceReminderConsent),
        voiceReminderConsentAt: customer.voiceReminderConsentAt || null,
        capturedAt: new Date(),
      },
    });
  } catch (createErr) {
    if (createErr.code === 11000) {
      return {
        success: false,
        statusCode: 409,
        code: 'DUPLICATE_ACTIVE_CALL',
        message: 'Another outbound call for this token is already active.',
      };
    }
    throw createErr;
  }

  try {
    const providerRes = await initiateOutboundCall({
      to: customer.phoneNumber,
      callId: voiceCall.callId,
    });

    voiceCall.callStatus = 'INITIATED';
    voiceCall.provider = providerRes.provider || 'twilio';
    voiceCall.providerCallId = providerRes.providerCallId || '';
    voiceCall.callStartTime = new Date();
    await voiceCall.save();

    await Token.findByIdAndUpdate(token._id, {
      $set: {
        lastVoiceCall: voiceCall._id,
        lastCallStatus: 'INITIATED',
        lastCallAt: voiceCall.callStartTime,
      },
    });

    await recordAuditLog({
      actor,
      officeId: resolvedOfficeId,
      action: 'VOICE_CALL_INITIATED',
      entityType: 'VoiceCall',
      entityId: voiceCall._id,
      summary: `Initiated AI reminder call ${voiceCall.callId} for token ${token.tokenNumber} (${maskPhoneNumber(customer.phoneNumber)})`,
      details: { tokenNumber: token.tokenNumber, callType, provider: voiceCall.provider },
    });

    emitVoiceCallEvent(
      'voiceCall:initiated',
      {
        call: sanitizeVoiceCallForClient(voiceCall),
        tokenId: token._id.toString(),
        tokenNumber: token.tokenNumber,
        callStatus: 'INITIATED',
      },
      { officeId: resolvedOfficeId, userId: customer._id, tokenId: token._id }
    );

    return {
      success: true,
      statusCode: 201,
      message: `Real outbound call ${voiceCall.callId} initiated via ${voiceCall.provider}.`,
      data: sanitizeVoiceCallForClient(voiceCall),
    };
  } catch (providerErr) {
    voiceCall.callStatus = 'FAILED';
    voiceCall.callEndTime = new Date();
    voiceCall.errorMessage = String(providerErr.message || 'Provider call initiation failed').slice(0, 500);
    voiceCall.callOutcome = 'PROVIDER_INITIATION_FAILED';
    await voiceCall.save();

    await Token.findByIdAndUpdate(token._id, {
      $set: {
        lastVoiceCall: voiceCall._id,
        lastCallStatus: 'FAILED',
        lastCallAt: voiceCall.callEndTime,
      },
    });

    emitVoiceCallEvent(
      'voiceCall:failed',
      {
        call: sanitizeVoiceCallForClient(voiceCall),
        tokenId: token._id.toString(),
        tokenNumber: token.tokenNumber,
        callStatus: 'FAILED',
        errorMessage: voiceCall.errorMessage,
      },
      { officeId: resolvedOfficeId, userId: customer._id, tokenId: token._id }
    );

    const statusCode = providerErr.code === 'TELEPHONY_UNCONFIGURED' ? 503 : 502;
    return {
      success: false,
      statusCode,
      code: providerErr.code || 'PROVIDER_CALL_FAILED',
      message: voiceCall.errorMessage,
      data: sanitizeVoiceCallForClient(voiceCall),
    };
  }
}

/**
 * Retries a failed or unanswered call within configured office retry policy limits.
 */
export async function retryVoiceCallById({ callRecordId, officeId, actor }) {
  const existing = await VoiceCall.findById(callRecordId).lean();
  if (!existing) {
    return { success: false, statusCode: 404, message: 'Voice call record not found.' };
  }

  if (normalizeRole(actor.role) !== ROLES.SUPER_ADMIN && String(existing.officeId) !== String(officeId)) {
    return { success: false, statusCode: 403, message: 'Access denied to another office call.' };
  }

  if (!['FAILED', 'NO_ANSWER', 'BUSY', 'CANCELLED'].includes(existing.callStatus)) {
    return {
      success: false,
      statusCode: 400,
      message: `Only FAILED, NO_ANSWER, BUSY, or CANCELLED calls can be retried (current: ${existing.callStatus}).`,
    };
  }

  const office = await Business.findById(existing.officeId).select('voiceCallSettings').lean();
  const maxRetries = office?.voiceCallSettings?.maxRetryAttempts ?? Number(process.env.VOICE_CALL_MAX_RETRIES ?? 2);
  if ((existing.retryCount || 0) >= maxRetries) {
    return {
      success: false,
      statusCode: 400,
      message: `Maximum retry limit (${maxRetries}) reached for this call chain.`,
    };
  }

  return initiateVoiceCallForToken({
    tokenId: existing.tokenId,
    officeId: existing.officeId,
    actor,
    callType: 'RETRY',
    parentCallId: existing._id,
    retryCount: (existing.retryCount || 0) + 1,
  });
}

function mapTwilioCallStatus(rawStatus = '') {
  const s = String(rawStatus || '').trim().toLowerCase();
  const map = {
    queued: 'QUEUED',
    initiated: 'INITIATED',
    ringing: 'RINGING',
    'in-progress': 'IN_PROGRESS',
    answered: 'ANSWERED',
    completed: 'COMPLETED',
    'no-answer': 'NO_ANSWER',
    busy: 'BUSY',
    failed: 'FAILED',
    canceled: 'CANCELLED',
    cancelled: 'CANCELLED',
  };
  return map[s] || null;
}

/**
 * Idempotent Twilio status callback handler. Never duplicates side effects on repeated webhooks.
 */
export async function handleProviderStatusEvent({ callId, body = {} }) {
  const callSid = body.CallSid || body.providerCallId || '';
  const rawStatus = body.CallStatus || body.callStatus || '';
  const mappedStatus = mapTwilioCallStatus(rawStatus);

  const query = callId
    ? { callId }
    : callSid
      ? { providerCallId: callSid }
      : null;

  if (!query || !mappedStatus) {
    return { ok: false, message: 'Missing call identifier or call status.' };
  }

  const eventKey = `${callSid || callId}:${mappedStatus}:${body.SequenceNumber || rawStatus}`;
  const voiceCall = await VoiceCall.findOne(query);
  if (!voiceCall) {
    return { ok: false, message: 'VoiceCall record not found.' };
  }

  // Idempotency guard against duplicate Twilio retries
  if (voiceCall.webhookEventIds.includes(eventKey)) {
    return { ok: true, duplicate: true, call: sanitizeVoiceCallForClient(voiceCall) };
  }

  voiceCall.webhookEventIds.push(eventKey);
  if (callSid && !voiceCall.providerCallId) voiceCall.providerCallId = callSid;

  const isTerminal = ['COMPLETED', 'NO_ANSWER', 'BUSY', 'FAILED', 'CANCELLED'].includes(mappedStatus);
  if (!['COMPLETED', 'NO_ANSWER', 'BUSY', 'FAILED', 'CANCELLED'].includes(voiceCall.callStatus) || isTerminal) {
    voiceCall.callStatus = mappedStatus;
  }

  if (mappedStatus === 'ANSWERED' || mappedStatus === 'IN_PROGRESS') {
    if (!voiceCall.callStartTime) voiceCall.callStartTime = new Date();
  }

  if (isTerminal) {
    voiceCall.callEndTime = new Date();
    const dur = Number(body.CallDuration || body.Duration || 0);
    if (Number.isFinite(dur) && dur >= 0) voiceCall.duration = dur;

    if (mappedStatus === 'NO_ANSWER') {
      voiceCall.callOutcome = 'NO_ANSWER';
      if (voiceCall.detectedIntent === 'NONE') voiceCall.detectedIntent = 'NO_RESPONSE';
    } else if (mappedStatus === 'BUSY') {
      voiceCall.callOutcome = 'LINE_BUSY';
    } else if (mappedStatus === 'FAILED') {
      voiceCall.callOutcome = 'CALL_FAILED';
      voiceCall.errorMessage = body.ErrorMessage || voiceCall.errorMessage || 'Call failed at telephony carrier.';
    } else if (mappedStatus === 'COMPLETED' && !voiceCall.callOutcome) {
      voiceCall.callOutcome = voiceCall.recipientVerified ? 'COMPLETED_NO_DECISION' : 'COMPLETED_UNVERIFIED';
    }
  }

  await voiceCall.save();

  await Token.findByIdAndUpdate(voiceCall.tokenId, {
    $set: {
      lastVoiceCall: voiceCall._id,
      lastCallStatus: voiceCall.callStatus,
      lastCallAt: new Date(),
    },
  });

  const eventMap = {
    RINGING: 'voiceCall:ringing',
    ANSWERED: 'voiceCall:answered',
    IN_PROGRESS: 'voiceCall:answered',
    COMPLETED: 'voiceCall:completed',
    NO_ANSWER: 'voiceCall:noAnswer',
    BUSY: 'voiceCall:noAnswer',
    FAILED: 'voiceCall:failed',
  };
  const socketEvent = eventMap[mappedStatus] || 'voiceCall:updated';
  emitVoiceCallEvent(
    socketEvent,
    {
      call: sanitizeVoiceCallForClient(voiceCall),
      tokenId: voiceCall.tokenId.toString(),
      callStatus: voiceCall.callStatus,
      arrivalConfirmation: voiceCall.arrivalConfirmation,
      expectedDelayMinutes: voiceCall.expectedDelayMinutes,
    },
    { officeId: voiceCall.officeId, userId: voiceCall.customerId, tokenId: voiceCall.tokenId }
  );

  return { ok: true, call: sanitizeVoiceCallForClient(voiceCall) };
}

/**
 * Interactive Twilio Gather webhook handler for greeting, recipient verification,
 * booking announcement, natural speech & keypad intent execution.
 */
export async function handleVoiceInteractionWebhook({ callId, stage = 'greeting', body = {}, webhookBaseUrl = '' }) {
  const voiceCall = await VoiceCall.findOne({ callId });
  if (!voiceCall) {
    return buildHangupTwiml('Sorry, this appointment reminder session is no longer active. Goodbye.');
  }

  const cfg = getTelephonyConfig();
  const base = (webhookBaseUrl || cfg.webhookBaseUrl || '').replace(/\/+$/, '');
  const ctx = await fetchFreshTokenContext(voiceCall.tokenId);
  if (!ctx) {
    return buildHangupTwiml('Sorry, we could not locate your QueueLess booking record. Goodbye.');
  }

  const speechResult = scrubSensitiveText(body.SpeechResult || '');
  const digits = String(body.Digits || '').trim();
  const confidence = body.Confidence ? Number(body.Confidence) : null;

  // STAGE 1: Initial Automated Greeting + Recipient Verification
  if (stage === 'greeting' && !speechResult && !digits) {
    const greeting = buildRecipientGreetingScript(ctx);
    voiceCall.callStatus = 'IN_PROGRESS';
    if (!voiceCall.callStartTime) voiceCall.callStartTime = new Date();
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: greeting, intent: 'GREETING' });
    await voiceCall.save();

    return buildGatherTwiml({
      promptText: greeting,
      actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=verify-recipient`,
      fallbackText: 'We did not hear a response. Please view your live token pass online. Goodbye.',
    });
  }

  // Record customer response in transcript
  if (speechResult || digits) {
    voiceCall.conversationTranscript.push({
      speaker: 'CUSTOMER',
      text: speechResult || `[Keypad pressed: ${digits}]`,
      confidence,
    });
  }

  // STAGE 2: Process Recipient Identity Check before revealing details
  if (stage === 'verify-recipient' || !voiceCall.recipientVerified) {
    const check = await classifyCustomerIntent({
      speechResult,
      digits,
      isRecipientStage: true,
    });

    if (check.intent === 'RECIPIENT_CONFIRMED') {
      voiceCall.recipientVerified = true;
      voiceCall.detectedIntent = 'RECIPIENT_CONFIRMED';
      const announcement = buildBookingAnnouncementScript(ctx);
      voiceCall.conversationTranscript.push({
        speaker: 'AI',
        text: announcement,
        intent: 'BOOKING_ANNOUNCEMENT',
      });
      await voiceCall.save();

      return buildGatherTwiml({
        promptText: announcement,
        actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=handle-intent`,
        fallbackText: 'Thank you. You can confirm or manage your token anytime in QueueLess. Goodbye.',
      });
    }

    if (check.intent === 'WRONG_PERSON') {
      voiceCall.detectedIntent = 'WRONG_PERSON';
      voiceCall.callStatus = 'COMPLETED';
      voiceCall.callEndTime = new Date();
      voiceCall.callOutcome = 'WRONG_RECIPIENT';
      const msg = 'Thank you for letting us know. We apologize for the inconvenience. Have a good day. Goodbye.';
      voiceCall.conversationTranscript.push({ speaker: 'AI', text: msg, intent: 'WRONG_PERSON' });
      await voiceCall.save();
      return buildHangupTwiml(msg);
    }

    // Unclear recipient reply -> ask once more politely without disclosing private booking details
    voiceCall.unclearAttempts = (voiceCall.unclearAttempts || 0) + 1;
    if (voiceCall.unclearAttempts >= 2) {
      voiceCall.detectedIntent = 'UNCLEAR';
      voiceCall.callStatus = 'COMPLETED';
      voiceCall.callEndTime = new Date();
      voiceCall.callOutcome = 'UNVERIFIED_RECIPIENT_ENDED';
      const bye = 'We could not confirm the intended recipient. For your privacy, we will end this call now. Goodbye.';
      voiceCall.conversationTranscript.push({ speaker: 'AI', text: bye, intent: 'UNCLEAR' });
      await voiceCall.save();
      return buildHangupTwiml(bye);
    }

    const retryPrompt = `Sorry, I did not catch that. Am I speaking with ${ctx.customerName}? Press 1 for yes, or press 2 for no.`;
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: retryPrompt, intent: 'RETRY_RECIPIENT' });
    await voiceCall.save();
    return buildGatherTwiml({
      promptText: retryPrompt,
      actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=verify-recipient`,
    });
  }

  // STAGE 3: Process Customer Booking Intent
  const result = await classifyCustomerIntent({
    speechResult,
    digits,
    isRecipientStage: false,
    pendingCancellationConfirm: voiceCall.pendingCancellationConfirm,
  });

  voiceCall.detectedIntent = result.intent;

  if (result.intent === 'ARRIVAL_CONFIRMED') {
    const now = new Date();
    voiceCall.arrivalConfirmation = 'CONFIRMED';
    voiceCall.pendingCancellationConfirm = false;
    voiceCall.callOutcome = 'ARRIVAL_CONFIRMED';
    voiceCall.callStatus = 'COMPLETED';
    voiceCall.callEndTime = now;

    const reply = `Thank you for confirming your arrival for token ${ctx.tokenNumber}. We look forward to seeing you at ${ctx.officeName}. Goodbye.`;
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: reply, intent: 'ARRIVAL_CONFIRMED' });
    await voiceCall.save();

    const updatedToken = await Token.findByIdAndUpdate(
      ctx.token._id,
      {
        $set: {
          arrivalConfirmation: 'CONFIRMED',
          arrivalConfirmedAt: now,
          lastVoiceCall: voiceCall._id,
          lastCallStatus: 'COMPLETED',
          lastCallAt: now,
        },
      },
      { new: true }
    ).populate('service business queue');

    broadcastTokenUpdate(updatedToken);
    emitVoiceCallEvent(
      'voiceCall:arrivalConfirmed',
      {
        call: sanitizeVoiceCallForClient(voiceCall),
        tokenId: ctx.token._id.toString(),
        tokenNumber: ctx.tokenNumber,
        arrivalConfirmation: 'CONFIRMED',
      },
      { officeId: voiceCall.officeId, userId: voiceCall.customerId, tokenId: ctx.token._id }
    );

    return buildHangupTwiml(reply);
  }

  if (result.intent === 'RUNNING_LATE') {
    const now = new Date();
    const delayMins = result.delayMinutes || null;
    voiceCall.arrivalConfirmation = 'RUNNING_LATE';
    voiceCall.expectedDelayMinutes = delayMins;
    voiceCall.pendingCancellationConfirm = false;
    voiceCall.callOutcome = delayMins ? `RUNNING_LATE_${delayMins}_MINS` : 'RUNNING_LATE';
    voiceCall.callStatus = 'COMPLETED';
    voiceCall.callEndTime = now;

    const reply = 'Thank you for informing us. We have notified the office about your expected delay. Your queue position remains unchanged. Safe travels. Goodbye.';
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: reply, intent: 'RUNNING_LATE' });
    await voiceCall.save();

    const updatedToken = await Token.findByIdAndUpdate(
      ctx.token._id,
      {
        $set: {
          arrivalConfirmation: 'RUNNING_LATE',
          expectedDelayMinutes: delayMins,
          lastVoiceCall: voiceCall._id,
          lastCallStatus: 'COMPLETED',
          lastCallAt: now,
        },
      },
      { new: true }
    ).populate('service business queue');

    await Notification.create({
      user: ctx.token.user?._id || ctx.token.user,
      token: ctx.token._id,
      business: voiceCall.officeId,
      type: 'VOICE_RUNNING_LATE',
      title: `Customer Running Late — ${ctx.tokenNumber}`,
      message: `${ctx.customerName} reported running late${delayMins ? ` by ~${delayMins} minutes` : ''} during AI reminder call.`,
    });

    broadcastTokenUpdate(updatedToken);
    emitVoiceCallEvent(
      'voiceCall:runningLate',
      {
        call: sanitizeVoiceCallForClient(voiceCall),
        tokenId: ctx.token._id.toString(),
        tokenNumber: ctx.tokenNumber,
        arrivalConfirmation: 'RUNNING_LATE',
        expectedDelayMinutes: delayMins,
      },
      { officeId: voiceCall.officeId, userId: voiceCall.customerId, tokenId: ctx.token._id }
    );

    return buildHangupTwiml(reply);
  }

  if (result.intent === 'REPEAT_DETAILS') {
    const freshCtx = await fetchFreshTokenContext(voiceCall.tokenId);
    const repeatScript = buildBookingAnnouncementScript(freshCtx || ctx);
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: repeatScript, intent: 'REPEAT_DETAILS' });
    await voiceCall.save();

    return buildGatherTwiml({
      promptText: repeatScript,
      actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=handle-intent`,
    });
  }

  if (result.intent === 'UNABLE_TO_ATTEND' || result.intent === 'CANCEL_REQUEST') {
    voiceCall.pendingCancellationConfirm = true;
    voiceCall.arrivalConfirmation = 'UNABLE_TO_ATTEND';
    await voiceCall.save();

    await Token.findByIdAndUpdate(ctx.token._id, {
      $set: { arrivalConfirmation: 'UNABLE_TO_ATTEND' },
    });

    const confirmPrompt =
      result.intent === 'UNABLE_TO_ATTEND'
        ? `Understood, we have noted that you may not be able to attend token ${ctx.tokenNumber}. Would you like to permanently cancel this token, or inquire about rescheduling? Press 9 or say confirm cancellation to cancel, press 5 to hear rescheduling options, or hang up to keep your booking.`
        : `You requested to cancel token ${ctx.tokenNumber} at ${ctx.officeName}. To permanently confirm cancellation, please say confirm cancellation or press 9 now. Or press 1 to keep your booking.`;

    voiceCall.conversationTranscript.push({ speaker: 'AI', text: confirmPrompt, intent: result.intent });
    await voiceCall.save();

    return buildGatherTwiml({
      promptText: confirmPrompt,
      actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=handle-intent`,
      fallbackText: 'Your booking was not cancelled. You can cancel or manage your token anytime in QueueLess. Goodbye.',
    });
  }

  if (result.intent === 'CANCEL_CONFIRMED') {
    const now = new Date();
    voiceCall.pendingCancellationConfirm = false;
    voiceCall.arrivalConfirmation = 'UNABLE_TO_ATTEND';
    voiceCall.callOutcome = 'TOKEN_CANCELLED';
    voiceCall.callStatus = 'COMPLETED';
    voiceCall.callEndTime = now;

    // Execute existing authorized cancellation workflow (reindexes queue, records audit, emits Socket & SMTP email)
    try {
      await updateTokenStatus(ctx.token._id.toString(), 'cancelled', {
        actor: ctx.token.user ? { _id: ctx.token.user._id || ctx.token.user, name: ctx.customerName, role: 'CUSTOMER' } : null,
        notes: `Cancelled via verified AI reminder call (${voiceCall.callId})`,
      });
    } catch {
      // Token may already be cancelled concurrently
    }

    const bye = `Your token ${ctx.tokenNumber} at ${ctx.officeName} has been cancelled. We have sent a cancellation email confirmation. Goodbye.`;
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: bye, intent: 'CANCEL_CONFIRMED' });
    await voiceCall.save();

    emitVoiceCallEvent(
      'voiceCall:cancellationRequested',
      {
        call: sanitizeVoiceCallForClient(voiceCall),
        tokenId: ctx.token._id.toString(),
        tokenNumber: ctx.tokenNumber,
        callOutcome: 'TOKEN_CANCELLED',
        arrivalConfirmation: 'UNABLE_TO_ATTEND',
      },
      { officeId: voiceCall.officeId, userId: voiceCall.customerId, tokenId: ctx.token._id }
    );

    return buildHangupTwiml(bye);
  }

  if (result.intent === 'RESCHEDULE_REQUEST') {
    const now = new Date();
    voiceCall.pendingCancellationConfirm = false;
    voiceCall.callOutcome = 'RESCHEDULE_INQUIRY';
    voiceCall.callStatus = 'COMPLETED';
    voiceCall.callEndTime = now;

    const reply =
      `Rescheduling at ${ctx.officeName} is subject to live counter availability. We cannot assign a new time automatically on this call. Please open QueueLess to push back or book a new token when convenient. Goodbye.`;
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: reply, intent: 'RESCHEDULE_REQUEST' });
    await voiceCall.save();

    return buildHangupTwiml(reply);
  }

  // UNCLEAR or NO_RESPONSE: do not guess intent!
  voiceCall.unclearAttempts = (voiceCall.unclearAttempts || 0) + 1;
  if (voiceCall.unclearAttempts >= 2 || result.intent === 'NO_RESPONSE') {
    voiceCall.callStatus = 'COMPLETED';
    voiceCall.callEndTime = new Date();
    voiceCall.callOutcome = 'UNCLEAR_ENDED_POLITELY';
    const bye = 'We could not understand your response clearly. We will leave your booking unchanged. You can manage your token anytime in QueueLess. Goodbye.';
    voiceCall.conversationTranscript.push({ speaker: 'AI', text: bye, intent: 'UNCLEAR' });
    await voiceCall.save();
    return buildHangupTwiml(bye);
  }

  const clarifyPrompt =
    'I did not catch that clearly. Please press 1 to confirm your arrival, press 2 if running late, press 3 to repeat details, or press 4 to request cancellation.';
  voiceCall.conversationTranscript.push({ speaker: 'AI', text: clarifyPrompt, intent: 'UNCLEAR_PROMPT' });
  await voiceCall.save();

  return buildGatherTwiml({
    promptText: clarifyPrompt,
    actionUrl: `${base}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=handle-intent`,
  });
}

/**
 * Sends a real transactional SMS reminder for a booking via the configured SMS provider.
 */
export async function sendBookingSmsReminder({ tokenId, officeId, actor }) {
  const token = await Token.findById(tokenId)
    .populate('business', 'name')
    .populate('service', 'name')
    .lean();

  if (!token) return { success: false, statusCode: 404, message: 'Token not found.' };
  if (normalizeRole(actor.role) !== ROLES.SUPER_ADMIN && String(token.business?._id || token.business) !== String(officeId)) {
    return { success: false, statusCode: 403, message: 'Access denied to another office.' };
  }
  if (!token.user) {
    return { success: false, statusCode: 400, message: 'No registered customer linked to this token.' };
  }

  const customer = await User.findById(token.user)
    .select('name phoneNumber phoneVerified voiceReminderConsent voiceReminderOptOutAt')
    .lean();

  if (!customer?.phoneNumber || !customer.phoneVerified) {
    return {
      success: false,
      statusCode: 400,
      message: 'Customer mobile number must be OTP-verified before sending SMS reminders.',
    };
  }

  if (!getSmsProviderConfig().configured) {
    return {
      success: false,
      statusCode: 503,
      message: 'SMS provider is not configured on the server.',
    };
  }

  const msgText = `QueueLess Reminder: Token ${token.tokenNumber} at ${token.business?.name || 'Office'} (${token.service?.name || 'Service'}). Position #${token.position}, est wait ~${token.estimatedWaitMinutes ?? 0} mins.`;
  const smsRes = await sendSmsMessage({ to: customer.phoneNumber, body: msgText });
  if (!smsRes.sent) {
    return { success: false, statusCode: 503, message: smsRes.message || 'SMS delivery failed.' };
  }

  await recordAuditLog({
    actor,
    officeId: token.business?._id || token.business,
    action: 'SMS_REMINDER_SENT',
    entityType: 'Token',
    entityId: token._id,
    summary: `Sent transactional SMS reminder for ${token.tokenNumber} to ${maskPhoneNumber(customer.phoneNumber)}`,
  });

  if (customer._id) {
    const notif = await Notification.create({
      user: customer._id,
      token: token._id,
      business: token.business?._id || token.business,
      type: 'SMS_REMINDER',
      title: `SMS Reminder Sent — ${token.tokenNumber}`,
      message: `Reminder dispatched to ${maskPhoneNumber(customer.phoneNumber)}.`,
    });
    sendUserNotification(customer._id.toString(), notif);
  }

  return {
    success: true,
    statusCode: 200,
    message: `SMS reminder sent to ${maskPhoneNumber(customer.phoneNumber)}.`,
    data: { provider: smsRes.provider, providerMessageId: smsRes.providerMessageId },
  };
}

export { sanitizeVoiceCallForClient };
