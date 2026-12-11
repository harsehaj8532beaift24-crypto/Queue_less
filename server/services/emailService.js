import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import EmailLog from '../models/EmailLog.js';
import Token from '../models/Token.js';
import User from '../models/User.js';
import {
  buildTokenBookedEmail,
  buildTokenApproachingEmail,
  buildTokenCalledEmail,
  buildTokenServingEmail,
  buildTokenSkippedEmail,
  buildTokenCompletedEmail,
  buildTokenCancelledEmail,
  buildWelcomeEmail,
  buildOtpLoginEmail,
  buildAccountInviteEmail,
} from './emailTemplates.js';
import { getFrontendBaseUrl } from '../utils/urlHelper.js';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

let cachedTransporter = null;
let cachedConfigKey = '';
let cachedEthereal = null;
let etherealPromise = null;
let transportOverride = null;

function shouldUseDevFallback(explicit) {
  if (explicit !== undefined) return Boolean(explicit);
  return (
    process.env.NODE_ENV !== 'production' &&
    !process.env.JEST_WORKER_ID &&
    process.env.SMTP_DEV_FALLBACK !== 'false'
  );
}

async function getOrCreateEtherealAccount() {
  if (cachedEthereal) return cachedEthereal;
  if (!etherealPromise) {
    etherealPromise = nodemailer
      .createTestAccount()
      .then((account) => {
        const transporter = nodemailer.createTransport({
          host: account.smtp.host,
          port: account.smtp.port,
          secure: account.smtp.secure,
          auth: {
            user: account.user,
            pass: account.pass,
          },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
        cachedEthereal = { transporter, user: account.user };
        console.info(`📧 [EmailService] Ethereal dev mailbox initialized (${account.user}) because SMTP_USER is not configured.`);
        return cachedEthereal;
      })
      .catch((err) => {
        etherealPromise = null;
        console.warn('[EmailService] Unable to initialize Ethereal dev mailbox:', err.message);
        return null;
      });
  }
  return etherealPromise;
}

function createBrevoTransporter(apiKey) {
  return {
    async sendMail(mailOptions) {
      const fromStr = mailOptions.from || '';
      const match = fromStr.match(/^(?:"?([^"]*)"?\s)?<?([^>]+@[^>]+)>?$/);
      const senderEmail = (match && match[2]) || process.env.EMAIL_FROM || process.env.SMTP_USER || 'noreply@queueless.local';
      const senderName = (match && match[1]) || process.env.EMAIL_FROM_NAME || 'QueueLess';

      const payload = {
        sender: { name: senderName, email: senderEmail },
        to: [{ email: mailOptions.to }],
        subject: mailOptions.subject,
        htmlContent: mailOptions.html || undefined,
        textContent: mailOptions.text || undefined,
      };

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'accept': 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.message || `Brevo API error (${res.status})`);
        err.statusCode = res.status;
        throw err;
      }
      return { messageId: data.messageId || `brevo-${Date.now()}` };
    },
  };
}

async function resolveTransporter({ allowDevFallback = false } = {}) {
  const cfg = getSmtpConfig();
  if (transportOverride) {
    return {
      transporter: transportOverride,
      transportMode: 'OVERRIDE',
      fromEmail: cfg.fromEmail || cfg.user || 'noreply@queueless.local',
      fromName: cfg.fromName || 'QueueLess',
    };
  }
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoApiKey) {
    return {
      transporter: createBrevoTransporter(brevoApiKey),
      transportMode: 'BREVO_HTTP',
      fromEmail: cfg.fromEmail || cfg.user || 'noreply@queueless.local',
      fromName: cfg.fromName || 'QueueLess',
    };
  }
  if (cfg.isConfigured) {
    return {
      transporter: getTransporter(),
      transportMode: 'SMTP',
      fromEmail: cfg.fromEmail,
      fromName: cfg.fromName || 'QueueLess',
    };
  }
  if (allowDevFallback && process.env.NODE_ENV !== 'production') {
    const ethereal = await getOrCreateEtherealAccount();
    if (ethereal) {
      return {
        transporter: ethereal.transporter,
        transportMode: 'ETHEREAL_DEV',
        fromEmail: cfg.fromEmail || ethereal.user,
        fromName: cfg.fromName || 'QueueLess',
      };
    }
  }
  return null;
}

export function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}

export function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const portRaw = (process.env.SMTP_PORT || '').trim();
  const port = portRaw ? Number(portRaw) : 587;
  const secureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' || secureEnv === '1' || port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const fromEmail = (process.env.EMAIL_FROM || user || '').trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'QueueLess').trim();

  const isConfigured = Boolean(host && port && user && pass && fromEmail);

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromName,
    isConfigured,
  };
}

/**
 * Allows injecting a mock or Ethereal Nodemailer transport during automated tests.
 */
export function setEmailTransportOverride(customTransport) {
  transportOverride = customTransport;
}

export function getTransporter() {
  if (transportOverride) return transportOverride;

  const cfg = getSmtpConfig();
  if (!cfg.isConfigured) return null;

  const configKey = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}`;
  if (!cachedTransporter || cachedConfigKey !== configKey) {
    cachedTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });
    cachedConfigKey = configKey;
  }

  return cachedTransporter;
}

export async function verifySmtpConnection() {
  try {
    const transporter = getTransporter();
    if (!transporter) {
      return {
        configured: false,
        verified: false,
        message: 'SMTP credentials are not configured in environment variables.',
      };
    }
    await transporter.verify();
    return {
      configured: true,
      verified: true,
      message: 'SMTP server connection verified.',
    };
  } catch (err) {
    return {
      configured: true,
      verified: false,
      message: err?.message || 'SMTP verification failed.',
    };
  }
}

function isTransientSmtpError(err) {
  if (!err) return false;
  const transientCodes = ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ESOCKET', 'EAI_AGAIN', 'EPIPE'];
  if (transientCodes.includes(err.code)) return true;
  if (typeof err.responseCode === 'number' && err.responseCode >= 400 && err.responseCode < 500) {
    return true;
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveRecipientEmail(tokenDoc) {
  if (tokenDoc.customerEmail && tokenDoc.customerEmail.trim()) {
    return tokenDoc.customerEmail.trim().toLowerCase();
  }
  if (tokenDoc.user) {
    if (typeof tokenDoc.user === 'object' && tokenDoc.user.email) {
      return tokenDoc.user.email.trim().toLowerCase();
    }
    const user = await User.findById(tokenDoc.user).select('email').lean();
    if (user?.email) {
      return user.email.trim().toLowerCase();
    }
  }
  return '';
}

function buildEmailContent(notificationType, ctx, extra = {}) {
  switch (notificationType) {
    case 'TOKEN_BOOKED':
      return buildTokenBookedEmail(ctx);
    case 'TOKEN_APPROACHING':
      return buildTokenApproachingEmail(ctx);
    case 'TOKEN_CALLED':
      return buildTokenCalledEmail(ctx, { isRecall: false });
    case 'TOKEN_RECALLED':
      return buildTokenCalledEmail(ctx, { isRecall: true });
    case 'TOKEN_SERVING':
      return buildTokenServingEmail(ctx);
    case 'TOKEN_SKIPPED':
      return buildTokenSkippedEmail(ctx);
    case 'TOKEN_COMPLETED':
      return buildTokenCompletedEmail(ctx);
    case 'TOKEN_CANCELLED':
      return buildTokenCancelledEmail(ctx);
    default:
      return null;
  }
}

/**
 * Sends a deduplicated, retried, database-logged email for a token event.
 * Never throws so queue operations are never broken by email issues.
 */
export async function sendTokenEmailNotification(
  tokenOrId,
  notificationType,
  extra = {}
) {
  const { retryDelaysMs = [400, 1200] } = extra;

  try {
    const tokenDoc =
      tokenOrId &&
      typeof tokenOrId === 'object' &&
      tokenOrId.business?.name &&
      tokenOrId.service?.name
        ? tokenOrId
        : await Token.findById(tokenOrId?._id || tokenOrId)
            .populate('business', 'name officeCode address city contactEmail contactPhone contactDetails')
            .populate('service', 'name prefix averageServiceMinutes')
            .populate('user', 'name email')
            .lean();

    if (!tokenDoc) {
      return { sent: false, status: 'TOKEN_NOT_FOUND' };
    }

    // Build deduplication eventKey
    const eventKey =
      notificationType === 'TOKEN_RECALLED'
        ? `${tokenDoc._id}:TOKEN_RECALLED:${extra.recallCount || tokenDoc.recallCount || 1}`
        : `${tokenDoc._id}:${notificationType}`;

    // Deduplication check before sending
    const existingLog = await EmailLog.findOne({ eventKey }).lean();
    if (existingLog && (existingLog.deliveryStatus === 'SENT' || existingLog.deliveryStatus === 'PENDING')) {
      return { sent: false, duplicate: true, status: existingLog.deliveryStatus, logId: existingLog._id };
    }

    const recipientEmail = await resolveRecipientEmail(tokenDoc);
    const officeId = tokenDoc.business?._id || tokenDoc.business || null;
    const userId = tokenDoc.user?._id || tokenDoc.user || null;

    // Email missing check
    if (!recipientEmail) {
      const log = await EmailLog.findOneAndUpdate(
        { eventKey },
        {
          $set: {
            user: userId,
            token: tokenDoc._id,
            office: officeId,
            email: '',
            notificationType,
            deliveryStatus: 'SKIPPED_NO_EMAIL',
            errorMessage: 'No registered email address available for this token.',
          },
        },
        { upsert: true, new: true }
      );
      return { sent: false, status: 'SKIPPED_NO_EMAIL', logId: log._id };
    }

    // Email validation check
    if (!isValidEmail(recipientEmail)) {
      const log = await EmailLog.findOneAndUpdate(
        { eventKey },
        {
          $set: {
            user: userId,
            token: tokenDoc._id,
            office: officeId,
            email: recipientEmail,
            notificationType,
            deliveryStatus: 'SKIPPED_INVALID_EMAIL',
            errorMessage: `Invalid recipient email format: ${recipientEmail}`,
          },
        },
        { upsert: true, new: true }
      );
      return { sent: false, status: 'SKIPPED_INVALID_EMAIL', logId: log._id };
    }

    let attachments = [];
    let qrCid = '';
    const qrEvents = ['TOKEN_BOOKED', 'TOKEN_APPROACHING', 'TOKEN_CALLED', 'TOKEN_RECALLED'];
    if (qrEvents.includes(notificationType) && (tokenDoc.qrCodeData || tokenDoc.tokenNumber)) {
      try {
        const qrPayload = tokenDoc.qrCodeData || String(tokenDoc.tokenNumber);
        const qrBuffer = await QRCode.toBuffer(qrPayload, {
          width: 220,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        qrCid = 'queueless-qr';
        attachments = [
          {
            filename: `QueueLess-Pass-${tokenDoc.tokenNumber}.png`,
            content: qrBuffer,
            contentType: 'image/png',
            cid: qrCid,
          },
        ];
      } catch (qrErr) {
        console.warn(`[EmailService] QR buffer generation failed for ${tokenDoc.tokenNumber}:`, qrErr.message);
      }
    }

    const content = buildEmailContent(
      notificationType,
      {
        token: tokenDoc,
        office: tokenDoc.business,
        service: tokenDoc.service,
        qrCid,
      },
      extra
    );

    if (!content) {
      return { sent: false, status: 'UNSUPPORTED_EVENT' };
    }
    if (attachments.length > 0) {
      content.attachments = attachments;
    }

    return deliverEmailWithLog({
      eventKey,
      userId,
      tokenId: tokenDoc._id,
      officeId,
      recipientEmail,
      notificationType,
      content,
      retryDelaysMs,
      deduplicate: true,
      allowDevFallback: extra.allowDevFallback ?? false,
    });
  } catch (err) {
    console.warn(`[EmailService] Unexpected error processing ${notificationType}:`, err.message);
    return { sent: false, status: 'ERROR', error: err.message };
  }
}

async function recordSkippedLog({
  eventKey,
  userId = null,
  tokenId = null,
  officeId = null,
  recipientEmail = '',
  notificationType,
  subject = '',
  deliveryStatus,
  errorMessage = '',
}) {
  const log = await EmailLog.findOneAndUpdate(
    { eventKey },
    {
      $set: {
        user: userId,
        token: tokenId,
        office: officeId,
        email: recipientEmail,
        notificationType,
        subject,
        deliveryStatus,
        errorMessage,
      },
    },
    { upsert: true, new: true }
  );
  return { sent: false, status: deliveryStatus, logId: log._id };
}

/**
 * Shared transactional delivery + retry + EmailLog audit helper.
 */
async function deliverEmailWithLog({
  eventKey,
  userId = null,
  tokenId = null,
  officeId = null,
  recipientEmail,
  notificationType,
  content,
  retryDelaysMs = [400, 1200],
  deduplicate = true,
  allowDevFallback = false,
}) {
  const resolved = await resolveTransporter({ allowDevFallback });

  if (!recipientEmail) {
    return recordSkippedLog({
      eventKey,
      userId,
      tokenId,
      officeId,
      recipientEmail: '',
      notificationType,
      subject: content?.subject || '',
      deliveryStatus: 'SKIPPED_NO_EMAIL',
      errorMessage: 'No registered email address available.',
    });
  }

  if (!isValidEmail(recipientEmail)) {
    return recordSkippedLog({
      eventKey,
      userId,
      tokenId,
      officeId,
      recipientEmail,
      notificationType,
      subject: content?.subject || '',
      deliveryStatus: 'SKIPPED_INVALID_EMAIL',
      errorMessage: `Invalid recipient email format: ${recipientEmail}`,
    });
  }

  if (!resolved || !resolved.transporter) {
    return recordSkippedLog({
      eventKey,
      userId,
      tokenId,
      officeId,
      recipientEmail,
      notificationType,
      subject: content?.subject || '',
      deliveryStatus: 'SKIPPED_SMTP_UNCONFIGURED',
      errorMessage: 'SMTP transport is not configured (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM).',
    });
  }

  const { transporter, transportMode, fromEmail, fromName } = resolved;

  // Atomically claim PENDING log record to guard concurrent duplicate sends when deduplicate=true
  let logRecord;
  try {
    const filter = deduplicate
      ? { eventKey, deliveryStatus: { $nin: ['SENT', 'PENDING'] } }
      : { eventKey };

    logRecord = await EmailLog.findOneAndUpdate(
      filter,
      {
        $set: {
          user: userId,
          token: tokenId,
          office: officeId,
          email: recipientEmail.trim().toLowerCase(),
          notificationType,
          subject: content.subject,
          deliveryStatus: 'PENDING',
          errorMessage: '',
        },
      },
      { upsert: true, new: true }
    );
  } catch (dupErr) {
    if (dupErr.code === 11000) {
      return { sent: false, duplicate: true, status: 'DUPLICATE_PREVENTED' };
    }
    throw dupErr;
  }

  const mailOptions = {
    from: `"${fromName || 'QueueLess'}" <${fromEmail || 'noreply@queueless.local'}>`,
    to: recipientEmail.trim().toLowerCase(),
    subject: content.subject,
    text: content.text,
    html: content.html,
    ...(Array.isArray(content.attachments) && content.attachments.length > 0
      ? { attachments: content.attachments }
      : {}),
  };

  const maxAttempts = 1 + retryDelaysMs.length;
  let lastError = null;
  let attempts = 0;

  for (let i = 0; i < maxAttempts; i++) {
    attempts = i + 1;
    try {
      const info = await transporter.sendMail(mailOptions);
      const previewUrl =
        transportMode === 'ETHEREAL_DEV' ? nodemailer.getTestMessageUrl(info) || '' : '';
      if (previewUrl) {
        console.info(
          `📧 [EmailService] Dev Ethereal Preview (${notificationType} -> ${recipientEmail}): ${previewUrl}`
        );
      }
      await EmailLog.findByIdAndUpdate(logRecord._id, {
        $set: {
          deliveryStatus: 'SENT',
          attempts,
          messageId: info?.messageId || '',
          errorMessage: '',
          sentAt: new Date(),
        },
      });
      return {
        sent: true,
        status: 'SENT',
        transportMode,
        previewUrl,
        attempts,
        messageId: info?.messageId || '',
        logId: logRecord._id,
      };
    } catch (err) {
      lastError = err;
      const canRetry = i < retryDelaysMs.length && isTransientSmtpError(err);
      if (canRetry) {
        await sleep(retryDelaysMs[i]);
        continue;
      }
      break;
    }
  }

  const errMsg = lastError?.message || 'Unknown SMTP delivery failure';
  await EmailLog.findByIdAndUpdate(logRecord._id, {
    $set: {
      deliveryStatus: 'FAILED',
      attempts,
      errorMessage: errMsg.slice(0, 500),
    },
  });
  console.warn(`[EmailService] Failed to send ${notificationType} to ${recipientEmail}: ${errMsg}`);
  return {
    sent: false,
    status: 'FAILED',
    attempts,
    error: errMsg,
    logId: logRecord._id,
  };
}

/**
 * Sends a deduplicated welcome email to a newly registered user.
 * Never throws so registration succeeds even if SMTP is unconfigured or offline.
 */
export async function sendWelcomeEmail(user, extra = {}) {
  try {
    if (!user?.email) {
      return { sent: false, status: 'SKIPPED_NO_EMAIL' };
    }
    const recipientEmail = String(user.email).trim().toLowerCase();
    const userId = user._id || null;
    const eventKey = `welcome:${userId || recipientEmail}`;

    const existing = await EmailLog.findOne({ eventKey }).lean();
    if (existing && (existing.deliveryStatus === 'SENT' || existing.deliveryStatus === 'PENDING')) {
      return { sent: false, duplicate: true, status: existing.deliveryStatus, logId: existing._id };
    }

    const portalUrl = getFrontendBaseUrl();
    const content = buildWelcomeEmail(user, portalUrl);
    return await deliverEmailWithLog({
      eventKey,
      userId,
      recipientEmail,
      notificationType: 'WELCOME_EMAIL',
      content,
      retryDelaysMs: extra.retryDelaysMs || [400, 1200],
      deduplicate: true,
      allowDevFallback: shouldUseDevFallback(extra.allowDevFallback),
    });
  } catch (err) {
    console.warn('[EmailService] Unexpected welcome email error:', err.message);
    return { sent: false, status: 'ERROR', error: err.message };
  }
}

export function triggerWelcomeEmail(user) {
  setImmediate(() => {
    sendWelcomeEmail(user).catch((err) => {
      console.warn('[EmailService] Async welcome email error:', err.message);
    });
  });
}

/**
 * Sends a single-use OTP email for passwordless email login.
 */
export async function sendOtpLoginEmail({
  user,
  email,
  otp,
  expiresMinutes = 10,
  retryDelaysMs = [300],
  allowDevFallback,
}) {
  try {
    const recipientEmail = String(user?.email || email || '').trim().toLowerCase();
    const eventKey = `otp:${recipientEmail}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const content = buildOtpLoginEmail({
      name: user?.name || '',
      email: recipientEmail,
      otp,
      expiresMinutes,
    });

    return await deliverEmailWithLog({
      eventKey,
      userId: user?._id || null,
      recipientEmail,
      notificationType: 'EMAIL_OTP',
      content,
      retryDelaysMs,
      deduplicate: false,
      allowDevFallback: shouldUseDevFallback(allowDevFallback),
    });
  } catch (err) {
    console.warn('[EmailService] Unexpected OTP email error:', err.message);
    return { sent: false, status: 'ERROR', error: err.message };
  }
}

/**
 * Non-blocking fire-and-forget wrapper so queue operations & HTTP responses never stall on SMTP.
 */
export function triggerTokenEmailEvent(tokenOrId, notificationType, extra = {}) {
  setImmediate(() => {
    sendTokenEmailNotification(tokenOrId, notificationType, {
      ...extra,
      allowDevFallback: shouldUseDevFallback(extra.allowDevFallback),
    }).catch((err) => {
      console.warn(`[EmailService] Async trigger error (${notificationType}):`, err.message);
    });
  });
}

/**
 * Sends account invitation / activation or access reset email to an Office Admin / Staff / Doctor.
 * Never emails plain-text passwords.
 */
export async function sendAccountInviteEmail({
  user,
  officeId = null,
  officeName = 'QueueLess Office',
  roleLabel = 'Office Staff',
  setupToken = '',
  isReset = false,
  retryDelaysMs = [300],
  allowDevFallback,
}) {
  try {
    if (!user?.email) {
      return { sent: false, status: 'SKIPPED_NO_EMAIL' };
    }
    const recipientEmail = String(user.email).trim().toLowerCase();
    const baseUrl = getFrontendBaseUrl();
    const setupUrl = setupToken
      ? `${baseUrl}/login?mode=reset&token=${encodeURIComponent(setupToken)}&email=${encodeURIComponent(recipientEmail)}`
      : `${baseUrl}/office/login`;
    const notificationType = isReset ? 'ACCESS_RESET' : 'ACCOUNT_INVITE';
    const eventKey = `${notificationType.toLowerCase()}:${user._id || recipientEmail}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;

    const content = buildAccountInviteEmail({
      name: user.name || '',
      email: recipientEmail,
      roleLabel,
      officeName,
      setupUrl,
      setupToken,
      isReset,
    });

    return await deliverEmailWithLog({
      eventKey,
      userId: user._id || null,
      officeId,
      recipientEmail,
      notificationType,
      content,
      retryDelaysMs,
      deduplicate: false,
      allowDevFallback: shouldUseDevFallback(allowDevFallback),
    });
  } catch (err) {
    console.warn('[EmailService] Unexpected account invite email error:', err.message);
    return { sent: false, status: 'ERROR', error: err.message };
  }
}

export function triggerAccountInviteEmail(params) {
  setImmediate(() => {
    sendAccountInviteEmail(params).catch((err) => {
      console.warn('[EmailService] Async invite email error:', err.message);
    });
  });
}
