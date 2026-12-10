import twilio from 'twilio';

let telephonyOverride = null;

/**
 * Allows injecting a deterministic mock telephony provider inside automated Jest test suites only.
 */
export function setTelephonyOverride(providerImpl) {
  telephonyOverride = providerImpl;
}

export function getTelephonyConfig() {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const fromNumber = (process.env.TWILIO_PHONE_NUMBER || '').trim();
  const webhookBaseUrl = (process.env.TWILIO_WEBHOOK_BASE_URL || '').trim().replace(/\/+$/, '');
  const voiceName = (process.env.TWILIO_VOICE_NAME || 'Polly.Aditi').trim();
  const language = (process.env.TWILIO_VOICE_LANGUAGE || 'en-IN').trim();

  const hasCredentials = Boolean(accountSid && authToken && fromNumber);
  const isHttpsWebhook = webhookBaseUrl.startsWith('https://');

  return {
    provider: 'twilio',
    accountSid,
    authToken,
    fromNumber,
    webhookBaseUrl,
    voiceName,
    language,
    configured: Boolean(hasCredentials && webhookBaseUrl),
    hasCredentials,
    isHttpsWebhook,
  };
}

export function isTelephonyReady() {
  if (telephonyOverride) return true;
  return getTelephonyConfig().configured;
}

/**
 * Initiates an actual outbound Twilio Programmable Voice call.
 * Throws TELEPHONY_UNCONFIGURED if Twilio credentials or public webhook base URL are missing.
 */
export async function initiateOutboundCall({ to, callId }) {
  if (telephonyOverride) {
    return telephonyOverride.initiateCall({ to, callId });
  }

  const cfg = getTelephonyConfig();
  if (!cfg.hasCredentials) {
    const err = new Error(
      'Twilio Voice is not configured on the server. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, and TWILIO_WEBHOOK_BASE_URL in server/.env.'
    );
    err.code = 'TELEPHONY_UNCONFIGURED';
    throw err;
  }

  if (!cfg.webhookBaseUrl) {
    const err = new Error(
      'TWILIO_WEBHOOK_BASE_URL is required so Twilio can stream speech and call status callbacks to your server (use an HTTPS public URL or ngrok tunnel).'
    );
    err.code = 'TELEPHONY_UNCONFIGURED';
    throw err;
  }

  const client = twilio(cfg.accountSid, cfg.authToken);
  const responseUrl = `${cfg.webhookBaseUrl}/api/voice/webhook/response?callId=${encodeURIComponent(callId)}&stage=greeting`;
  const statusUrl = `${cfg.webhookBaseUrl}/api/voice/webhook/status?callId=${encodeURIComponent(callId)}`;

  let call;
  try {
    call = await client.calls.create({
      to,
      from: cfg.fromNumber,
      url: responseUrl,
      method: 'POST',
    });
  } catch (err) {
    if (/trial accounts have limited parameter access/i.test(err?.message || '')) {
      const fallbackTwiml = new twilio.twiml.VoiceResponse();
      fallbackTwiml.say(
        { voice: cfg.voiceName || 'Polly.Aditi', language: cfg.language || 'en-IN' },
        'Hello! This is the QueueLess appointment reminder assistant. Please be present at the venue, your turn is coming up in the queue. Thank you.'
      );
      fallbackTwiml.hangup();
      call = await client.calls.create({
        to,
        from: cfg.fromNumber,
        twiml: fallbackTwiml.toString(),
      });
    } else {
      throw err;
    }
  }

  return {
    provider: 'twilio',
    providerCallId: call.sid,
    providerStatus: call.status || 'queued',
  };
}

/**
 * Validates incoming Twilio webhook X-Twilio-Signature headers cleanly.
 */
export function validateTwilioWebhookRequest(req) {
  if (telephonyOverride && typeof telephonyOverride.validateWebhook === 'function') {
    return telephonyOverride.validateWebhook(req);
  }

  const cfg = getTelephonyConfig();
  if (!cfg.authToken) {
    return {
      valid: false,
      reason: 'TWILIO_AUTH_TOKEN is not configured; cannot validate provider webhook signature.',
    };
  }

  const signature = req.headers['x-twilio-signature'];
  if (!signature || typeof signature !== 'string') {
    return { valid: false, reason: 'Missing X-Twilio-Signature header.' };
  }

  const baseUrl = cfg.webhookBaseUrl || `${req.protocol}://${req.get('host')}`;
  const fullUrl = `${baseUrl}${req.originalUrl}`;
  const params = req.body && typeof req.body === 'object' ? req.body : {};

  const isValid = twilio.validateRequest(cfg.authToken, signature, fullUrl, params);
  if (!isValid) {
    return { valid: false, reason: 'Invalid X-Twilio-Signature.' };
  }
  return { valid: true };
}

/**
 * Generates Twilio TwiML <Response><Gather>...</Gather> XML for interactive speech & keypad input.
 */
export function buildGatherTwiml({
  promptText,
  actionUrl,
  fallbackText = 'We did not receive your response. Please check your QueueLess pass online. Goodbye.',
}) {
  const cfg = getTelephonyConfig();
  const twiml = new twilio.twiml.VoiceResponse();
  const gather = twiml.gather({
    input: 'speech dtmf',
    action: actionUrl,
    method: 'POST',
    speechTimeout: 'auto',
    timeout: 6,
    numDigits: 1,
    language: cfg.language || 'en-IN',
    hints: 'yes, no, confirm, running late, minutes late, cancel, confirm cancel, repeat, reschedule',
  });
  gather.say({ voice: cfg.voiceName || 'Polly.Aditi', language: cfg.language || 'en-IN' }, promptText);

  if (fallbackText) {
    twiml.say({ voice: cfg.voiceName || 'Polly.Aditi', language: cfg.language || 'en-IN' }, fallbackText);
    twiml.hangup();
  }
  return twiml.toString();
}

/**
 * Generates final spoken TwiML response and ends the call cleanly.
 */
export function buildHangupTwiml(closingText) {
  const cfg = getTelephonyConfig();
  const twiml = new twilio.twiml.VoiceResponse();
  if (closingText) {
    twiml.say({ voice: cfg.voiceName || 'Polly.Aditi', language: cfg.language || 'en-IN' }, closingText);
  }
  twiml.hangup();
  return twiml.toString();
}
