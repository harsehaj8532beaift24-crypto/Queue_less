import twilio from 'twilio';
import Otp from '../models/Otp.js';
import User from '../models/User.js';
import { recordAuditLog } from './auditService.js';

const OTP_COOLDOWN_SECONDS = 30;
const OTP_MAX_VERIFY_ATTEMPTS = 5;
const OTP_RATE_WINDOW_MINUTES = 15;
const OTP_MAX_REQUESTS_PER_WINDOW = 5;

let smsTransportOverride = null;

/**
 * Allows injecting a mock SMS transport inside automated Jest test suites only.
 */
export function setSmsTransportOverride(overrideFn) {
  smsTransportOverride = overrideFn;
}

export function getPhoneOtpExpirySeconds() {
  const val = Number(process.env.PHONE_OTP_EXPIRY_SECONDS || 300);
  return Number.isFinite(val) && val >= 60 ? val : 300;
}

/**
 * Validates and normalizes phone numbers to E.164 format.
 * Defaults to Indian (+91) validation when 10-digit domestic mobile is provided.
 */
export function normalizePhoneNumber(rawPhone, rawCountryCode = '+91') {
  const countryRaw = String(rawCountryCode || '+91').trim();
  const countryCode = countryRaw.startsWith('+')
    ? `+${countryRaw.replace(/[^\d]/g, '')}`
    : `+${countryRaw.replace(/[^\d]/g, '') || '91'}`;

  if (!rawPhone || typeof rawPhone !== 'string') {
    return { valid: false, e164: '', countryCode, error: 'Mobile number is required.' };
  }

  const trimmed = rawPhone.trim();
  // Keep leading + if present, strip formatting characters
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');

  if (!digits) {
    return { valid: false, e164: '', countryCode, error: 'Enter a valid mobile number.' };
  }

  let e164 = '';
  let resolvedCountryCode = countryCode;

  if (hasPlus) {
    e164 = `+${digits}`;
    if (e164.startsWith('+91') && digits.length === 12) {
      resolvedCountryCode = '+91';
    }
  } else if (countryCode === '+91') {
    const clean10 = digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits;

    if (!/^[6-9]\d{9}$/.test(clean10)) {
      return {
        valid: false,
        e164: '',
        countryCode: '+91',
        error: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
      };
    }
    e164 = `+91${clean10}`;
    resolvedCountryCode = '+91';
  } else {
    const ccDigits = countryCode.replace(/[^\d]/g, '');
    e164 = `+${ccDigits}${digits}`;
  }

  // Strict E.164 validation (plus + 8..15 digits)
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) {
    return {
      valid: false,
      e164: '',
      countryCode: resolvedCountryCode,
      error: 'Phone number must be in valid international format (e.g., +919876543210).',
    };
  }

  if (resolvedCountryCode === '+91' && !/^\+91[6-9]\d{9}$/.test(e164)) {
    return {
      valid: false,
      e164: '',
      countryCode: '+91',
      error: 'Indian mobile number must be 10 digits starting with 6-9 after +91.',
    };
  }

  return { valid: true, e164, countryCode: resolvedCountryCode, error: '' };
}

export function maskPhoneNumber(phoneNumber = '') {
  const s = String(phoneNumber || '').trim();
  if (s.length <= 4) return s ? '****' : '';
  return `${s.slice(0, Math.min(3, s.length - 4))}${'*'.repeat(Math.max(4, s.length - 7))}${s.slice(-4)}`;
}

export function getSmsProviderConfig() {
  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = (process.env.TWILIO_PHONE_NUMBER || '').trim();
  const twilioMessagingSid = (process.env.TWILIO_MESSAGING_SERVICE_SID || '').trim();
  const smsProvider = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
  const smsApiKey = (process.env.SMS_API_KEY || '').trim();
  const smsSenderId = (process.env.SMS_SENDER_ID || 'QUEUEL').trim();

  if (twilioSid && twilioToken && (twilioFrom || twilioMessagingSid)) {
    return {
      configured: true,
      provider: 'twilio',
      twilioSid,
      twilioToken,
      twilioFrom,
      twilioMessagingSid,
    };
  }

  if (smsProvider && smsApiKey && smsProvider !== 'none') {
    return {
      configured: true,
      provider: smsProvider,
      smsApiKey,
      smsSenderId,
    };
  }

  return {
    configured: false,
    provider: '',
  };
}

/**
 * Dispatches a transactional SMS through a configured SMS provider (never simulated).
 */
export async function sendSmsMessage({ to, body }) {
  if (smsTransportOverride) {
    return smsTransportOverride({ to, body });
  }

  const cfg = getSmsProviderConfig();
  if (!cfg.configured) {
    return {
      sent: false,
      status: 'SMS_UNCONFIGURED',
      message:
        'SMS delivery is unavailable because no real SMS provider is configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER (or SMS_PROVIDER/SMS_API_KEY) in server/.env.',
    };
  }

  if (cfg.provider === 'twilio') {
    const client = twilio(cfg.twilioSid, cfg.twilioToken);
    const payload = {
      to,
      body,
      ...(cfg.twilioMessagingSid ? { messagingServiceSid: cfg.twilioMessagingSid } : { from: cfg.twilioFrom }),
    };
    const msg = await client.messages.create(payload);
    return {
      sent: true,
      status: msg.status || 'queued',
      provider: 'twilio',
      providerMessageId: msg.sid,
    };
  }

  if (cfg.provider === 'fast2sms') {
    const domestic = to.startsWith('+91') ? to.slice(3) : to.replace(/[^\d]/g, '');
    const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: cfg.smsApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: body,
        numbers: domestic,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.return === false) {
      throw new Error(json.message || `Fast2SMS error (${resp.status})`);
    }
    return {
      sent: true,
      status: 'queued',
      provider: 'fast2sms',
      providerMessageId: json.request_id || '',
    };
  }

  throw new Error(`Unsupported SMS_PROVIDER "${cfg.provider}". Configure Twilio or Fast2SMS.`);
}

/**
 * Generates and sends a hashed phone verification OTP via the real configured SMS provider.
 * Rejects honestly with SMS_UNCONFIGURED if no provider is configured.
 */
export async function sendPhoneVerificationOtp(userId, rawPhone = null, rawCountryCode = '+91') {
  const user = await User.findById(userId);
  if (!user) {
    return { ok: false, statusCode: 404, message: 'Customer account not found.' };
  }

  const targetPhoneInput = rawPhone ? rawPhone : user.phoneNumber || user.phone;
  const targetCountry = rawCountryCode || user.phoneCountryCode || '+91';
  const parsed = normalizePhoneNumber(targetPhoneInput, targetCountry);

  if (!parsed.valid) {
    return { ok: false, statusCode: 400, message: parsed.error };
  }

  // Persist normalized unverified number if updated during send step
  if (parsed.e164 !== user.phoneNumber) {
    user.phoneNumber = parsed.e164;
    user.phone = parsed.e164;
    user.phoneCountryCode = parsed.countryCode;
    user.phoneVerified = false;
    user.phoneVerifiedAt = null;
    await user.save();
  }

  // Fail honestly before writing usable OTP if SMS provider is not configured
  const cfg = getSmsProviderConfig();
  if (!cfg.configured && !smsTransportOverride) {
    return {
      ok: false,
      statusCode: 503,
      code: 'SMS_UNCONFIGURED',
      message:
        'Phone OTP delivery is unavailable because an SMS provider (Twilio / SMS_PROVIDER) is not configured on the server.',
    };
  }

  const now = new Date();
  const latestOtp = await Otp.findOne({
    phoneNumber: parsed.e164,
    purpose: 'PHONE_VERIFY',
  }).sort({ createdAt: -1 });

  let requestCount = 1;
  let resendCount = 0;
  let windowStartedAt = now;

  if (latestOtp) {
    const secondsSince = Math.floor(
      (now.getTime() - new Date(latestOtp.lastSentAt || latestOtp.createdAt).getTime()) / 1000
    );
    if (secondsSince < OTP_COOLDOWN_SECONDS) {
      const retryAfterSeconds = OTP_COOLDOWN_SECONDS - secondsSince;
      return {
        ok: false,
        statusCode: 429,
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before requesting another verification OTP.`,
      };
    }

    const windowAgeMinutes =
      (now.getTime() - new Date(latestOtp.windowStartedAt || latestOtp.createdAt).getTime()) / 60000;
    if (windowAgeMinutes < OTP_RATE_WINDOW_MINUTES) {
      if ((latestOtp.requestCount || 1) >= OTP_MAX_REQUESTS_PER_WINDOW) {
        return {
          ok: false,
          statusCode: 429,
          retryAfterSeconds: Math.max(60, Math.ceil((OTP_RATE_WINDOW_MINUTES - windowAgeMinutes) * 60)),
          message: 'Maximum SMS OTP requests reached. Please try again later.',
        };
      }
      requestCount = (latestOtp.requestCount || 1) + 1;
      resendCount = (latestOtp.resendCount || 0) + 1;
      windowStartedAt = latestOtp.windowStartedAt || latestOtp.createdAt;
    }
  }

  await Otp.updateMany(
    { phoneNumber: parsed.e164, purpose: 'PHONE_VERIFY', usedAt: null },
    { $set: { usedAt: now } }
  );

  const otpCode = Otp.generateNumericCode(6);
  const expirySeconds = getPhoneOtpExpirySeconds();
  const expiresAt = new Date(now.getTime() + expirySeconds * 1000);

  const otpDoc = await Otp.create({
    phoneNumber: parsed.e164,
    email: user.email,
    user: user._id,
    purpose: 'PHONE_VERIFY',
    otpHash: Otp.hashCode(otpCode),
    expiresAt,
    attempts: 0,
    maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
    resendCount,
    lastSentAt: now,
    requestCount,
    windowStartedAt,
  });

  try {
    const smsResult = await sendSmsMessage({
      to: parsed.e164,
      body: `QueueLess verification code: ${otpCode}. Valid for ${Math.ceil(expirySeconds / 60)} minutes. Do not share this code with anyone.`,
    });

    if (!smsResult.sent) {
      await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
      return {
        ok: false,
        statusCode: 503,
        code: smsResult.status || 'SMS_FAILED',
        message: smsResult.message || 'Unable to deliver verification SMS.',
      };
    }

    return {
      ok: true,
      statusCode: 200,
      message: `Verification OTP sent to ${maskPhoneNumber(parsed.e164)}.`,
      data: {
        phoneNumber: maskPhoneNumber(parsed.e164),
        expiresInSeconds: expirySeconds,
        cooldownSeconds: OTP_COOLDOWN_SECONDS,
        maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
        provider: smsResult.provider || cfg.provider,
      },
    };
  } catch (err) {
    await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
    return {
      ok: false,
      statusCode: 502,
      message: `SMS provider delivery failed: ${err.message}`,
    };
  }
}

/**
 * Verifies a 6-digit phone OTP with atomic single-use claim and brute-force lockout.
 */
export async function verifyPhoneVerificationOtp(userId, candidateOtp) {
  const user = await User.findById(userId);
  if (!user) {
    return { ok: false, statusCode: 404, message: 'Customer account not found.' };
  }

  const targetPhone = user.phoneNumber || user.phone;
  if (!targetPhone) {
    return { ok: false, statusCode: 400, message: 'No mobile number found on this account.' };
  }

  const code = String(candidateOtp || '').trim();
  if (!/^\d{4,8}$/.test(code)) {
    return { ok: false, statusCode: 400, message: 'Enter a valid numeric OTP code.' };
  }

  const otpDoc = await Otp.findOne({
    user: user._id,
    phoneNumber: targetPhone,
    purpose: 'PHONE_VERIFY',
    usedAt: null,
  }).sort({ createdAt: -1 });

  if (!otpDoc) {
    return { ok: false, statusCode: 400, message: 'No active phone verification OTP found. Request a new code.' };
  }

  const now = new Date();
  if (otpDoc.expiresAt <= now) {
    otpDoc.usedAt = now;
    await otpDoc.save();
    return { ok: false, statusCode: 400, message: 'This verification OTP has expired. Please request a new one.' };
  }

  if (otpDoc.attempts >= otpDoc.maxAttempts) {
    otpDoc.usedAt = now;
    await otpDoc.save();
    return { ok: false, statusCode: 429, message: 'Maximum OTP attempts exceeded. Please request a new OTP.' };
  }

  const expectedHash = Otp.hashCode(code);
  if (expectedHash !== otpDoc.otpHash) {
    otpDoc.attempts += 1;
    const locked = otpDoc.attempts >= otpDoc.maxAttempts;
    if (locked) otpDoc.usedAt = now;
    await otpDoc.save();
    const remaining = Math.max(0, otpDoc.maxAttempts - otpDoc.attempts);
    return {
      ok: false,
      statusCode: locked ? 429 : 400,
      message: locked
        ? 'Maximum OTP attempts exceeded. Please request a new verification OTP.'
        : `Incorrect OTP. ${remaining} attempt(s) remaining.`,
    };
  }

  const claimed = await Otp.findOneAndUpdate(
    { _id: otpDoc._id, usedAt: null },
    { $set: { usedAt: now } },
    { new: true }
  );
  if (!claimed) {
    return { ok: false, statusCode: 400, message: 'This OTP has already been used.' };
  }

  user.phoneVerified = true;
  user.phoneVerifiedAt = now;
  await user.save();

  await recordAuditLog({
    actor: user,
    action: 'PHONE_VERIFIED',
    entityType: 'User',
    entityId: user._id,
    summary: `Customer verified mobile number ${maskPhoneNumber(user.phoneNumber)}`,
  });

  return {
    ok: true,
    statusCode: 200,
    message: 'Mobile number verified successfully.',
    data: { user: user.toJSON() },
  };
}

/**
 * Updates registered mobile number and revokes verification until the new number passes OTP verification.
 */
export async function updateCustomerPhoneNumber(userId, rawPhone, rawCountryCode = '+91') {
  const user = await User.findById(userId);
  if (!user) {
    return { ok: false, statusCode: 404, message: 'Customer account not found.' };
  }

  const parsed = normalizePhoneNumber(rawPhone, rawCountryCode);
  if (!parsed.valid) {
    return { ok: false, statusCode: 400, message: parsed.error };
  }

  const changed = parsed.e164 !== user.phoneNumber;
  user.phoneNumber = parsed.e164;
  user.phone = parsed.e164;
  user.phoneCountryCode = parsed.countryCode;

  if (changed) {
    user.phoneVerified = false;
    user.phoneVerifiedAt = null;
    await Otp.updateMany(
      { user: user._id, purpose: 'PHONE_VERIFY', usedAt: null },
      { $set: { usedAt: new Date() } }
    );
  }

  await user.save();

  await recordAuditLog({
    actor: user,
    action: 'PHONE_NUMBER_UPDATED',
    entityType: 'User',
    entityId: user._id,
    summary: `Updated mobile number to ${maskPhoneNumber(parsed.e164)} (verification required: ${changed})`,
  });

  return {
    ok: true,
    statusCode: 200,
    message: changed
      ? 'Mobile number updated. Please verify the new number using SMS OTP before automated voice reminders can run.'
      : 'Mobile number unchanged.',
    data: { user: user.toJSON(), requiresVerification: !user.phoneVerified },
  };
}

/**
 * Updates explicit customer consent / opt-out for transactional AI voice reminders.
 */
export async function updateCustomerVoiceConsent(userId, enabled) {
  const user = await User.findById(userId);
  if (!user) {
    return { ok: false, statusCode: 404, message: 'Customer account not found.' };
  }

  const now = new Date();
  if (Boolean(enabled)) {
    if (!user.phoneNumber || !user.phoneVerified) {
      return {
        ok: false,
        statusCode: 400,
        message: 'Verify your mobile number via OTP before enabling automated AI voice reminders.',
      };
    }
    user.voiceReminderConsent = true;
    user.voiceReminderConsentAt = now;
    user.voiceReminderOptOutAt = null;
  } else {
    user.voiceReminderConsent = false;
    user.voiceReminderOptOutAt = now;
  }

  await user.save();

  await recordAuditLog({
    actor: user,
    action: user.voiceReminderConsent ? 'VOICE_CONSENT_ENABLED' : 'VOICE_CONSENT_WITHDRAWN',
    entityType: 'User',
    entityId: user._id,
    summary: user.voiceReminderConsent
      ? 'Customer opted in to transactional AI voice reminders'
      : 'Customer opted out / withdrew AI voice reminder consent',
  });

  return {
    ok: true,
    statusCode: 200,
    message: user.voiceReminderConsent
      ? 'Automated transactional AI voice reminders enabled.'
      : 'Voice reminder consent withdrawn. Future automated calls are blocked.',
    data: { user: user.toJSON() },
  };
}
