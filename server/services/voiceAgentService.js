import Token from '../models/Token.js';
import Queue from '../models/Queue.js';
import Counter from '../models/Counter.js';
import { calculateWaitTimePrediction } from './predictionService.js';

/**
 * Scrubs any accidental OTP-like 6-digit sequences or sensitive tokens from stored transcripts.
 */
export function scrubSensitiveText(text = '') {
  return String(text || '')
    .replace(/\b\d{6}\b/g, '[REDACTED_CODE]')
    .replace(/\b(?:\d[ -]*?){12,16}\b/g, '[REDACTED_NUMBER]')
    .trim()
    .slice(0, 1000);
}

function formatReadableTime(dateVal) {
  if (!dateVal) return '';
  return new Date(dateVal).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatReadableDate(dateStr, fallbackDate) {
  const src = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date(fallbackDate || Date.now());
  if (Number.isNaN(src.getTime())) return dateStr || '';
  return src.toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatSpokenToken(tokenNumber = '') {
  return String(tokenNumber || '').split('').join(' ').replace(/\s*-\s*/g, ', dash, ');
}

/**
 * Fetches live token, queue position, ahead count, active counters, and latest prediction from MongoDB.
 * Never returns fabricated counters, doctors, or waiting times.
 */
export async function fetchFreshTokenContext(tokenId) {
  const token = await Token.findById(tokenId)
    .populate('business', 'name officeCode address city state pincode category')
    .populate('service', 'name prefix averageServiceMinutes isActive availability')
    .populate('queue', 'name status activeCounters peakMultiplier')
    .populate('assignedStaff', 'name specialization role')
    .populate('assignedCounterId', 'name counterNumber status')
    .populate('user', 'name email phoneNumber phoneVerified voiceReminderConsent')
    .lean();

  if (!token) return null;

  const business = token.business || {};
  const service = token.service || {};
  const queue = token.queue || {};

  // Live active tokens count ahead of this token in the same queue
  let peopleAhead = token.peopleAhead ?? 0;
  let position = token.position ?? peopleAhead + 1;
  let activeCounters = queue.activeCounters || 0;
  let estimatedWaitLabel = 'currently unavailable';

  if (queue._id && ['waiting', 'calling'].includes(token.status)) {
    const openCounters = await Counter.countDocuments({
      office: business._id,
      status: 'OPEN',
    });
    if (openCounters > 0) activeCounters = openCounters;

    const aheadCount = await Token.countDocuments({
      queue: queue._id,
      status: { $in: ['waiting', 'calling'] },
      joinedAt: { $lt: token.joinedAt },
    });
    peopleAhead = aheadCount;
    position = aheadCount + 1;

    try {
      const pred = await calculateWaitTimePrediction({
        businessId: business._id,
        serviceId: service._id,
        peopleAhead: aheadCount,
        activeCounters: Math.max(1, activeCounters || 1),
        defaultServiceMinutes: service.averageServiceMinutes || 10,
        peakMultiplier: queue.peakMultiplier || 1,
        isPriority: Boolean(token.isPriority && token.priorityStatus === 'verified'),
        partySize: token.partySize || 1,
      });
      if (Number.isFinite(pred?.estimatedMins)) {
        estimatedWaitLabel =
          pred.estimatedMins <= 1 ? 'less than 2 minutes' : `approximately ${pred.estimatedMins} minutes`;
      }
    } catch {
      if (Number.isFinite(token.estimatedWaitMinutes)) {
        estimatedWaitLabel = `approximately ${token.estimatedWaitMinutes} minutes`;
      }
    }
  } else if (token.status === 'serving') {
    peopleAhead = 0;
    position = 1;
    estimatedWaitLabel = 'you are currently being served';
  }

  const officeAddress = [business.address, business.city, business.state, business.pincode]
    .filter(Boolean)
    .join(', ');

  return {
    token,
    customerName: token.customerName || token.user?.name || 'Customer',
    tokenNumber: token.tokenNumber,
    officeName: business.name || 'the service office',
    officeAddress,
    departmentName: service.name || '',
    serviceName: service.name || '',
    doctorName: token.assignedDoctor || '',
    staffName: token.assignedStaffName || token.assignedStaff?.name || '',
    counterDisplay: token.assignedCounterId?.name || token.assignedCounter || '',
    bookingDate: formatReadableDate(token.bookingDate, token.joinedAt),
    bookingTime: token.predictionMeta?.expectedServiceStartTime || formatReadableTime(token.joinedAt),
    position,
    peopleAhead,
    estimatedWaitLabel,
    status: token.status,
  };
}

/**
 * Initial prompt: introduces automated assistant and verifies recipient before sharing booking details.
 */
export function buildRecipientGreetingScript(ctx) {
  return (
    `Hello! This is the automated QueueLess appointment reminder assistant calling on behalf of ${ctx.officeName}. ` +
    `Am I speaking with ${ctx.customerName}? Please say yes or press 1 to confirm, or say no or press 2 if I have reached the wrong person.`
  );
}

/**
 * Full database-driven booking announcement (never invents missing fields).
 */
export function buildBookingAnnouncementScript(ctx) {
  const parts = [
    `Thank you, ${ctx.customerName}. We are calling to remind you about your upcoming booking.`,
    `Your token number is ${formatSpokenToken(ctx.tokenNumber)}.`,
    `Here are your current booking details.`,
    `Office: ${ctx.officeName}.`,
  ];

  if (ctx.officeAddress) {
    parts.push(`Office address: ${ctx.officeAddress}.`);
  }
  if (ctx.departmentName) {
    parts.push(`Department and service: ${ctx.departmentName}.`);
  }
  if (ctx.doctorName) {
    parts.push(`Assigned doctor: ${ctx.doctorName}.`);
  }
  if (ctx.staffName && ctx.staffName !== ctx.doctorName) {
    parts.push(`Assigned staff: ${ctx.staffName}.`);
  }
  if (ctx.counterDisplay) {
    parts.push(`Counter: ${ctx.counterDisplay}.`);
  }
  if (ctx.bookingDate) {
    parts.push(`Booking date: ${ctx.bookingDate}.`);
  }
  if (ctx.bookingTime) {
    parts.push(`Scheduled or booking time: ${ctx.bookingTime}.`);
  }

  parts.push(`Your current queue position is ${ctx.position}.`);
  parts.push(
    ctx.peopleAhead === 0
      ? 'There are currently zero customers ahead of you.'
      : `There are ${ctx.peopleAhead} customers ahead of you.`
  );
  parts.push(`Your estimated waiting time is ${ctx.estimatedWaitLabel}.`);
  parts.push(`Please be present at ${ctx.officeName}, your turn is coming up in the queue.`);
  parts.push(
    'Would you like to confirm your arrival? You can say yes to confirm, say if you are running late, ask me to repeat details, or request cancellation. On your keypad, press 1 to confirm arrival, 2 if running late, 3 to repeat details, 4 to cancel, or 5 to ask about rescheduling.'
  );

  return parts.join(' ');
}

function extractDelayMinutes(text = '') {
  const normalized = String(text).toLowerCase();
  const hourMatch = normalized.match(/(\d+)\s*(?:hour|hr)/);
  if (hourMatch) return Math.min(240, Number(hourMatch[1]) * 60);
  if (normalized.includes('half an hour') || normalized.includes('half hour')) return 30;
  const minMatch = normalized.match(/(\d+)\s*(?:minute|min|mins)/);
  if (minMatch) return Math.min(240, Number(minMatch[1]));
  return null;
}

/**
 * Classifies natural speech via optional external AI model (when VOICE_AI_API_KEY is configured)
 * with deterministic NLU & DTMF keypad classification fallback.
 */
export async function classifyCustomerIntent({
  speechResult = '',
  digits = '',
  isRecipientStage = false,
  pendingCancellationConfirm = false,
}) {
  const d = String(digits || '').trim();
  const s = String(speechResult || '').trim().toLowerCase();

  // Stage 1: Verify intended recipient before disclosing any booking information
  if (isRecipientStage) {
    if (d === '1' || /\b(yes|yeah|yep|speaking|correct|this is|haan|ha|i am)\b/.test(s)) {
      return { intent: 'RECIPIENT_CONFIRMED', delayMinutes: null, confidence: 0.95 };
    }
    if (d === '2' || /\b(no|wrong|nope|not here|someone else|nahi)\b/.test(s)) {
      return { intent: 'WRONG_PERSON', delayMinutes: null, confidence: 0.95 };
    }
    return { intent: 'UNCLEAR', delayMinutes: null, confidence: 0.2 };
  }

  // Stage 2b: Explicit confirmation step required before executing token cancellation
  if (pendingCancellationConfirm) {
    if (d === '9' || /\b(confirm|yes|sure|cancel it|proceed)\b/.test(s)) {
      return { intent: 'CANCEL_CONFIRMED', delayMinutes: null, confidence: 0.98 };
    }
    if (d === '1' || /\b(no|keep|don't cancel|wait|stay)\b/.test(s)) {
      return { intent: 'ARRIVAL_CONFIRMED', delayMinutes: null, confidence: 0.9 };
    }
    return { intent: 'UNCLEAR', delayMinutes: null, confidence: 0.3 };
  }

  // Keypad shortcuts (DTMF)
  if (d === '1') return { intent: 'ARRIVAL_CONFIRMED', delayMinutes: null, confidence: 1.0 };
  if (d === '2') return { intent: 'RUNNING_LATE', delayMinutes: null, confidence: 1.0 };
  if (d === '3') return { intent: 'REPEAT_DETAILS', delayMinutes: null, confidence: 1.0 };
  if (d === '4') return { intent: 'CANCEL_REQUEST', delayMinutes: null, confidence: 1.0 };
  if (d === '5') return { intent: 'RESCHEDULE_REQUEST', delayMinutes: null, confidence: 1.0 };
  if (d === '9') return { intent: 'CANCEL_CONFIRMED', delayMinutes: null, confidence: 1.0 };

  // Deterministic high-precision NLU matching
  if (!s) {
    return { intent: 'NO_RESPONSE', delayMinutes: null, confidence: 1.0 };
  }

  if (/\b(repeat|again|pardon|didn'?t hear|details again)\b/.test(s)) {
    return { intent: 'REPEAT_DETAILS', delayMinutes: null, confidence: 0.94 };
  }
  if (/\b(reschedul|change (?:the )?(?:time|slot|date|appointment)|another slot|postpone|move my booking)\b/.test(s)) {
    return { intent: 'RESCHEDULE_REQUEST', delayMinutes: null, confidence: 0.92 };
  }
  if (/\b(cancel|drop my token|withdraw|delete booking)\b/.test(s)) {
    return { intent: 'CANCEL_REQUEST', delayMinutes: null, confidence: 0.95 };
  }
  if (/\b(cannot come|can'?t come|won'?t be able|unable to attend|not coming|cannot attend|can'?t make it)\b/.test(s)) {
    return { intent: 'UNABLE_TO_ATTEND', delayMinutes: null, confidence: 0.94 };
  }
  if (/\b(late|delay|delayed|traffic|stuck|behind schedule|reach in \d+|minutes)\b/.test(s)) {
    return {
      intent: 'RUNNING_LATE',
      delayMinutes: extractDelayMinutes(s),
      confidence: 0.92,
    };
  }
  if (/\b(yes|confirm|will come|i'?m coming|on my way|be there|definitely|haan|ok|okay)\b/.test(s)) {
    return { intent: 'ARRIVAL_CONFIRMED', delayMinutes: null, confidence: 0.92 };
  }

  // Optional external Voice AI classification (Gemini / OpenAI) for ambiguous natural speech
  const aiProvider = (process.env.VOICE_AI_PROVIDER || '').trim().toLowerCase();
  const aiKey = (process.env.VOICE_AI_API_KEY || '').trim();
  const aiModel = (process.env.VOICE_AI_MODEL || '').trim();

  if (aiKey && (aiProvider === 'gemini' || aiProvider === 'openai')) {
    try {
      const classified = await classifyViaExternalAi({
        provider: aiProvider,
        apiKey: aiKey,
        model: aiModel,
        utterance: speechResult,
      });
      if (classified) return classified;
    } catch {
      // Fall back safely to UNCLEAR rather than guessing
    }
  }

  return { intent: 'UNCLEAR', delayMinutes: null, confidence: 0.25 };
}

async function classifyViaExternalAi({ provider, apiKey, model, utterance }) {
  const prompt =
    'Classify this patient/customer phone reply into JSON {"intent":"<ONE_OF>","delayMinutes":<int|null>}. ' +
    'Allowed intents: ARRIVAL_CONFIRMED, RUNNING_LATE, UNABLE_TO_ATTEND, REPEAT_DETAILS, CANCEL_REQUEST, RESCHEDULE_REQUEST, UNCLEAR. ' +
    'If ambiguous return UNCLEAR. Utterance: ' +
    JSON.stringify(String(utterance || '').slice(0, 300));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model || 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
          temperature: 0,
        }),
        signal: controller.signal,
      });
      const json = await res.json();
      const parsed = JSON.parse(json.choices?.[0]?.message?.content || '{}');
      if (parsed.intent) {
        return {
          intent: parsed.intent,
          delayMinutes: parsed.delayMinutes ?? null,
          confidence: 0.85,
        };
      }
    } else if (provider === 'gemini') {
      const targetModel = model || 'gemini-2.5-flash';
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0 },
          }),
          signal: controller.signal,
        }
      );
      const json = await res.json();
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const parsed = JSON.parse(text);
      if (parsed.intent) {
        return {
          intent: parsed.intent,
          delayMinutes: parsed.delayMinutes ?? null,
          confidence: 0.85,
        };
      }
    }
  } finally {
    clearTimeout(timeout);
  }
  return null;
}
