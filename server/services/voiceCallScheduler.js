import Business from '../models/Business.js';
import Token from '../models/Token.js';
import VoiceCall from '../models/VoiceCall.js';
import { isTelephonyReady } from './telephonyService.js';
import { initiateVoiceCallForToken } from './voiceCallService.js';

let sweepIntervalHandle = null;

/**
 * Checks whether current local HH:MM is within the office's configured calling hours window.
 */
export function isWithinCallingHours(settings = {}, nowDate = new Date()) {
  const start = settings.callingHoursStart || '09:00';
  const end = settings.callingHoursEnd || '20:00';
  const pad = (n) => String(n).padStart(2, '0');
  const currentHHMM = `${pad(nowDate.getHours())}:${pad(nowDate.getMinutes())}`;
  return currentHHMM >= start && currentHHMM <= end;
}

/**
 * Trigger 1: Auto call after successful token booking (strictly opt-in via Office Settings).
 */
export async function schedulePostBookingVoiceCall(tokenId) {
  try {
    if (!isTelephonyReady()) return null;
    const token = await Token.findById(tokenId).select('business status').lean();
    if (!token || token.status !== 'waiting') return null;

    const office = await Business.findById(token.business).select('voiceCallSettings isActive status').lean();
    if (!office || !office.isActive || office.status !== 'ACTIVE') return null;
    if (!office.voiceCallSettings?.autoCallAfterBooking) return null;
    if (!isWithinCallingHours(office.voiceCallSettings)) return null;

    return await initiateVoiceCallForToken({
      tokenId: token._id,
      officeId: office._id,
      callType: 'BOOKING_CONFIRM',
    });
  } catch (err) {
    console.warn('[VoiceScheduler] Post-booking auto-call skipped:', err.message);
    return null;
  }
}

/**
 * Trigger 3: Auto call when token approaches front of queue (strictly opt-in via Office Settings).
 */
export async function scheduleApproachingVoiceCall(tokenId, peopleAhead) {
  try {
    if (!isTelephonyReady()) return null;
    const token = await Token.findById(tokenId).select('business status lastVoiceCall').lean();
    if (!token || token.status !== 'waiting') return null;

    const office = await Business.findById(token.business).select('voiceCallSettings isActive status').lean();
    if (!office?.voiceCallSettings?.autoCallWhenApproaching) return null;
    if (!isWithinCallingHours(office.voiceCallSettings)) return null;

    const threshold = office.voiceCallSettings.approachingPositionThreshold ?? 2;
    if (peopleAhead > threshold) return null;

    // Prevent repeating approaching automated calls if already called successfully or recently
    const existingApproaching = await VoiceCall.findOne({
      tokenId: token._id,
      callType: 'TOKEN_APPROACHING',
      callStatus: { $in: ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS', 'COMPLETED'] },
    }).lean();
    if (existingApproaching) return null;

    return await initiateVoiceCallForToken({
      tokenId: token._id,
      officeId: office._id,
      callType: 'TOKEN_APPROACHING',
    });
  } catch (err) {
    console.warn('[VoiceScheduler] Approaching auto-call skipped:', err.message);
    return null;
  }
}

/**
 * Trigger 2 & Retries: Periodic sweep for pre-appointment reminders & eligible retries
 * respecting consent, opt-outs, calling hours, retry limits, and retry intervals.
 */
export async function runScheduledVoiceReminderSweep() {
  if (!isTelephonyReady()) return { processed: 0 };

  const offices = await Business.find({
    isActive: true,
    status: 'ACTIVE',
    'voiceCallSettings.autoCallBeforeAppointment': true,
  })
    .select('_id voiceCallSettings')
    .lean();

  let triggered = 0;
  const now = new Date();

  for (const office of offices) {
    const settings = office.voiceCallSettings || {};
    if (!isWithinCallingHours(settings, now)) continue;

    // 1. Pre-appointment calls for tokens not yet called today
    const reminderLeadMs = (settings.reminderMinutesBefore ?? 30) * 60 * 1000;
    const candidateTokens = await Token.find({
      business: office._id,
      status: 'waiting',
      lastVoiceCall: null,
      estimatedWaitMinutes: { $lte: settings.reminderMinutesBefore ?? 30 },
      joinedAt: { $lte: new Date(now.getTime() - Math.min(reminderLeadMs, 5 * 60 * 1000)) },
    })
      .limit(10)
      .lean();

    for (const tok of candidateTokens) {
      const res = await initiateVoiceCallForToken({
        tokenId: tok._id,
        officeId: office._id,
        callType: 'PRE_APPOINTMENT',
      });
      if (res?.success) triggered++;
    }

    // 2. Bounded automatic retries for unanswered / busy / failed calls when enabled
    const retryStatuses = [];
    if (settings.retryOnNoAnswer) retryStatuses.push('NO_ANSWER');
    if (settings.retryOnBusy) retryStatuses.push('BUSY');
    if (settings.retryOnFailed) retryStatuses.push('FAILED');

    const maxRetries = settings.maxRetryAttempts ?? 2;
    const minIntervalMs = (settings.minRetryIntervalMinutes ?? 30) * 60 * 1000;

    if (retryStatuses.length > 0 && maxRetries > 0) {
      const retryCandidates = await VoiceCall.find({
        officeId: office._id,
        callStatus: { $in: retryStatuses },
        retryCount: { $lt: maxRetries },
        callEndTime: { $lte: new Date(now.getTime() - minIntervalMs) },
      })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();

      for (const call of retryCandidates) {
        // Ensure a newer retry or completed call hasn't already occurred
        const newerExists = await VoiceCall.exists({
          tokenId: call.tokenId,
          createdAt: { $gt: call.createdAt },
        });
        if (newerExists) continue;

        const res = await initiateVoiceCallForToken({
          tokenId: call.tokenId,
          officeId: office._id,
          callType: 'RETRY',
          parentCallId: call._id,
          retryCount: (call.retryCount || 0) + 1,
        });
        if (res?.success) triggered++;
      }
    }
  }

  return { processed: triggered };
}

export function startVoiceCallScheduler() {
  if (process.env.NODE_ENV === 'test' || sweepIntervalHandle) return;
  sweepIntervalHandle = setInterval(() => {
    runScheduledVoiceReminderSweep().catch((err) => {
      console.warn('[VoiceScheduler] Sweep error:', err.message);
    });
  }, 60 * 1000);
  if (typeof sweepIntervalHandle.unref === 'function') {
    sweepIntervalHandle.unref();
  }
}

export function stopVoiceCallScheduler() {
  if (sweepIntervalHandle) {
    clearInterval(sweepIntervalHandle);
    sweepIntervalHandle = null;
  }
}
