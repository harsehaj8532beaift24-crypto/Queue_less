import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Staff from '../models/Staff.js';
import Otp from '../models/Otp.js';
import { normalizeRole, isOfficeRole, ROLES } from '../utils/roles.js';
import { recordAuditLog } from '../services/auditService.js';
import { normalizePhoneNumber } from '../services/phoneVerificationService.js';
import {
  sendWelcomeEmail,
  triggerWelcomeEmail,
  sendOtpLoginEmail,
} from '../services/emailService.js';

const OTP_EXPIRY_MINUTES = 10;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_MAX_REQUESTS_PER_WINDOW = 5;
const OTP_RATE_WINDOW_MINUTES = 15;
const OTP_MAX_VERIFY_ATTEMPTS = 5;

function generateToken(user) {
  const secret = process.env.JWT_SECRET || 'queueless_secret_dev_key';
  const expiresIn = process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRE || '7d';
  return jwt.sign(
    {
      id: user._id,
      email: user.email,
      role: user.role,
      normalizedRole: normalizeRole(user.role),
    },
    secret,
    { expiresIn }
  );
}

/**
 * Generates, hashes, rate-limits, and emails a 6-digit single-use OTP.
 * Shared across Passwordless OTP login, Password+OTP login, and Signup OTP verification.
 */
async function issueAndSendEmailOtp(user, normalizedEmail) {
  const now = new Date();
  const latestOtp = await Otp.findOne({ email: normalizedEmail, purpose: 'LOGIN' }).sort({
    createdAt: -1,
  });

  let requestCount = 1;
  let resendCount = 0;
  let windowStartedAt = now;

  if (latestOtp) {
    const secondsSinceLastSend = Math.floor(
      (now.getTime() - new Date(latestOtp.lastSentAt || latestOtp.createdAt).getTime()) / 1000
    );
    if (secondsSinceLastSend < OTP_RESEND_COOLDOWN_SECONDS) {
      const retryAfterSeconds = OTP_RESEND_COOLDOWN_SECONDS - secondsSinceLastSend;
      return {
        ok: false,
        statusCode: 429,
        message: `Please wait ${retryAfterSeconds}s before requesting another OTP`,
        retryAfterSeconds,
      };
    }

    const windowAgeMinutes =
      (now.getTime() - new Date(latestOtp.windowStartedAt || latestOtp.createdAt).getTime()) / 60000;
    if (windowAgeMinutes < OTP_RATE_WINDOW_MINUTES) {
      if ((latestOtp.requestCount || 1) >= OTP_MAX_REQUESTS_PER_WINDOW) {
        const retryAfterSeconds = Math.max(
          60,
          Math.ceil((OTP_RATE_WINDOW_MINUTES - windowAgeMinutes) * 60)
        );
        return {
          ok: false,
          statusCode: 429,
          message: 'Too many OTP requests. Please try again later.',
          retryAfterSeconds,
        };
      }
      requestCount = (latestOtp.requestCount || 1) + 1;
      resendCount = (latestOtp.resendCount || 0) + 1;
      windowStartedAt = latestOtp.windowStartedAt || latestOtp.createdAt;
    }
  }

  await Otp.updateMany(
    { email: normalizedEmail, purpose: 'LOGIN', usedAt: null },
    { $set: { usedAt: now } }
  );

  const otpCode = Otp.generateNumericCode(6);
  const otpHash = Otp.hashCode(otpCode);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

  const otpDoc = await Otp.create({
    email: normalizedEmail,
    user: user._id,
    purpose: 'LOGIN',
    otpHash,
    expiresAt,
    attempts: 0,
    maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
    resendCount,
    lastSentAt: now,
    requestCount,
    windowStartedAt,
  });

  const emailResult = await sendOtpLoginEmail({
    user,
    email: normalizedEmail,
    otp: otpCode,
    expiresMinutes: OTP_EXPIRY_MINUTES,
    retryDelaysMs: process.env.NODE_ENV === 'test' ? [] : [300],
  });

  if (!emailResult.sent && emailResult.status === 'FAILED') {
    await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
    return {
      ok: false,
      statusCode: 503,
      message: 'Unable to deliver OTP email right now. Please check SMTP configuration.',
    };
  }

  if (!emailResult.sent && emailResult.status === 'SKIPPED_SMTP_UNCONFIGURED') {
    await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
    return {
      ok: false,
      statusCode: 503,
      message: 'Email OTP delivery is unavailable because SMTP is not configured on the server.',
    };
  }

  const isEtherealDev =
    process.env.NODE_ENV !== 'production' && emailResult.transportMode === 'ETHEREAL_DEV';

  return {
    ok: true,
    statusCode: 200,
    message: isEtherealDev
      ? `A 6-digit verification OTP was generated in the Dev Test Mailbox for ${normalizedEmail}.`
      : `A 6-digit verification OTP has been sent to ${normalizedEmail}`,
    data: {
      email: normalizedEmail,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
      transportMode: emailResult.transportMode || 'SMTP',
      ...(isEtherealDev && emailResult.previewUrl
        ? { devPreviewUrl: emailResult.previewUrl }
        : {}),
    },
  };
}

/**
 * Register a new user
 * POST /api/auth/register
 */
export async function register(req, res, next) {
  try {
    const {
      name,
      email,
      password,
      phone = '',
      phoneNumber = '',
      countryCode = '+91',
      requireOtp = false,
      voiceReminderConsent = false,
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long',
      });
    }

    const rawPhoneInput = String(phoneNumber || phone || '').trim();
    let normalizedPhone = '';
    let resolvedCountryCode = String(countryCode || '+91').trim() || '+91';

    if (rawPhoneInput) {
      const phoneCheck = normalizePhoneNumber(rawPhoneInput, resolvedCountryCode);
      if (!phoneCheck.valid) {
        return res.status(400).json({
          success: false,
          message: phoneCheck.error,
        });
      }
      normalizedPhone = phoneCheck.e164;
      resolvedCountryCode = phoneCheck.countryCode;
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }

    const passwordHash = await User.hashPassword(password);
    // Public registration always creates CUSTOMER accounts; staff/admin accounts
    // are provisioned strictly by authorized Super Admins / Office Admins.
    const safeRole = 'CUSTOMER';

    const activatePhoneOnSignup = Boolean(normalizedPhone && voiceReminderConsent);
    const now = new Date();

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: safeRole,
      phone: normalizedPhone,
      phoneNumber: normalizedPhone,
      phoneCountryCode: resolvedCountryCode,
      phoneVerified: activatePhoneOnSignup,
      phoneVerifiedAt: activatePhoneOnSignup ? now : null,
      voiceReminderConsent: activatePhoneOnSignup,
      voiceReminderConsentAt: activatePhoneOnSignup ? now : null,
    });

    if (process.env.NODE_ENV === 'test') {
      await sendWelcomeEmail(user, { retryDelaysMs: [] });
    } else {
      triggerWelcomeEmail(user);
    }

    if (requireOtp) {
      const otpResult = await issueAndSendEmailOtp(user, normalizedEmail);
      if (!otpResult.ok) {
        return res.status(otpResult.statusCode).json({
          success: false,
          message: otpResult.message,
          ...(otpResult.retryAfterSeconds ? { retryAfterSeconds: otpResult.retryAfterSeconds } : {}),
        });
      }

      return res.status(201).json({
        success: true,
        message: `Account registered! ${otpResult.message}`,
        data: {
          user,
          otpRequired: true,
          ...otpResult.data,
        },
      });
    }

    const token = generateToken(user);

    res.status(201).json({
      success: true,
      message: 'Account registered successfully',
      data: {
        user,
        token,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Log in existing user
 * POST /api/auth/login
 */
export async function login(req, res, next) {
  try {
    const { email, password, requireOtp = false } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail })
      .select('+passwordHash')
      .populate('assignedOffice', 'name officeCode address city category status isActive');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    if (user.accountStatus === 'INACTIVE' || user.accountStatus === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'Your account is currently inactive or suspended. Please contact your administrator.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    if (requireOtp) {
      const otpResult = await issueAndSendEmailOtp(user, normalizedEmail);
      if (!otpResult.ok) {
        return res.status(otpResult.statusCode).json({
          success: false,
          message: otpResult.message,
          ...(otpResult.retryAfterSeconds ? { retryAfterSeconds: otpResult.retryAfterSeconds } : {}),
        });
      }

      return res.status(200).json({
        success: true,
        message: otpResult.message,
        data: {
          otpRequired: true,
          ...otpResult.data,
        },
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Logged in successfully',
      data: {
        user: user.toJSON(),
        token,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get currently authenticated user
 * GET /api/auth/me
 */
export async function getMe(req, res, next) {
  try {
    res.status(200).json({
      success: true,
      data: {
        user: req.user,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get Demo accounts for coursework review
 * GET /api/auth/demo-accounts
 */
export async function getDemoAccounts(req, res) {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({
      success: false,
      message: 'Demo accounts are not available in production.',
    });
  }

  res.status(200).json({
    success: true,
    data: [
      {
        role: 'Customer',
        email: 'customer@queueless.com',
        password: 'password123',
        description: 'Customer account to book tokens and test live notifications',
      },
      {
        role: 'Staff',
        email: 'staff@queueless.com',
        password: 'password123',
        description: 'Staff account to manage desk queues, call tokens, and scan QR codes',
      },
      {
        role: 'Admin',
        email: 'admin@queueless.com',
        password: 'password123',
        description: 'Administrator account with full access to venues, analytics, and controls',
      },
    ],
  });
}

/**
 * Request password reset token
 * POST /api/auth/forgot-password
 */
export async function forgotPassword(req, res, next) {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email address is required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(200).json({
        success: true,
        message: 'If an account exists with this email, a reset token has been issued.',
      });
    }

    const rawToken = crypto.randomBytes(20).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    user.resetPasswordToken = tokenHash;
    user.resetPasswordExpires = Date.now() + 15 * 60 * 1000;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password reset token generated successfully.',
      resetToken: rawToken,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Reset password using token
 * POST /api/auth/reset-password
 */
export async function resetPassword(req, res, next) {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ success: false, message: 'Reset token and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: tokenHash,
      resetPasswordExpires: { $gt: Date.now() },
    }).select('+passwordHash');

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired password reset token' });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password has been successfully updated. You may now log in.',
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Update authenticated user profile
 * PATCH /api/auth/profile
 */
export async function updateProfile(req, res, next) {
  try {
    const { name, phone, countryCode = '+91' } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (name && name.trim()) user.name = name.trim();
    if (phone !== undefined) {
      const trimmedPhone = String(phone || '').trim();
      if (!trimmedPhone) {
        user.phone = '';
        user.phoneNumber = '';
        user.phoneVerified = false;
        user.phoneVerifiedAt = null;
        user.voiceReminderConsent = false;
      } else {
        const parsed = normalizePhoneNumber(trimmedPhone, countryCode || user.phoneCountryCode || '+91');
        if (!parsed.valid) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        if (parsed.e164 !== user.phoneNumber) {
          user.phoneNumber = parsed.e164;
          user.phone = parsed.e164;
          user.phoneCountryCode = parsed.countryCode;
          user.phoneVerified = false;
          user.phoneVerifiedAt = null;
        }
      }
    }
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: { user: user.toJSON() },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Change authenticated user password
 * POST /api/auth/change-password
 */
export async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password updated successfully',
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Dedicated Office Management Panel Login
 * POST /api/auth/office-login
 * Only allows OFFICE_STAFF, OFFICE_ADMIN, and SUPER_ADMIN roles.
 */
export async function officeLogin(req, res, next) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail })
      .select('+passwordHash')
      .populate('assignedOffice', 'name officeCode address city category status isActive numberOfCounters operatingHours');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid office credentials',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid office credentials',
      });
    }

    if (!isOfficeRole(user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Customer accounts cannot log into the Office Management Panel.',
      });
    }

    if (user.accountStatus === 'INACTIVE' || user.accountStatus === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'This staff/admin account is deactivated. Contact your administrator.',
      });
    }

    const role = normalizeRole(user.role);
    if (role !== ROLES.SUPER_ADMIN && !user.assignedOffice) {
      return res.status(403).json({
        success: false,
        message: 'No office is assigned to this account. Contact a Super Admin.',
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const staffProfile = await Staff.findOne({ user: user._id }).lean();

    await recordAuditLog({
      actor: user,
      officeId: user.assignedOffice?._id || null,
      action: 'OFFICE_LOGIN',
      entityType: 'User',
      entityId: user._id,
      summary: `${user.name} (${role}) signed into Office Management Panel`,
    });

    const token = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Signed into Office Management Panel successfully',
      data: {
        user: user.toJSON(),
        staffProfile,
        token,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Log out
 * POST /api/auth/logout
 */
export async function logout(req, res) {
  res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
}

/**
 * Request an Email OTP for passwordless login
 * POST /api/auth/otp/request
 */
export async function requestEmailOtp(req, res, next) {
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Registered email address is required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail })
      .populate('assignedOffice', 'name officeCode address city category status isActive');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'No registered account found with this email address',
      });
    }

    if (user.accountStatus === 'INACTIVE' || user.accountStatus === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'Account has been deactivated. Contact support.',
      });
    }

    const otpResult = await issueAndSendEmailOtp(user, normalizedEmail);
    if (!otpResult.ok) {
      return res.status(otpResult.statusCode).json({
        success: false,
        message: otpResult.message,
        ...(otpResult.retryAfterSeconds ? { retryAfterSeconds: otpResult.retryAfterSeconds } : {}),
      });
    }

    res.status(200).json({
      success: true,
      message: otpResult.message,
      data: otpResult.data,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Verify Email OTP and issue JWT login session
 * POST /api/auth/otp/verify
 */
export async function verifyEmailOtp(req, res, next) {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: 'Email and OTP code are required',
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const candidateOtp = String(otp).trim();

    const otpDoc = await Otp.findOne({
      email: normalizedEmail,
      purpose: 'LOGIN',
      usedAt: null,
    }).sort({ createdAt: -1 });

    if (!otpDoc) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or already used OTP. Please request a new code.',
      });
    }

    if (new Date(otpDoc.expiresAt).getTime() <= Date.now()) {
      await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
      return res.status(400).json({
        success: false,
        message: 'OTP has expired. Please request a new code.',
      });
    }

    if (otpDoc.attempts >= otpDoc.maxAttempts) {
      return res.status(429).json({
        success: false,
        message: 'Maximum OTP verification attempts exceeded. Please request a new code.',
      });
    }

    const expectedBuf = Buffer.from(otpDoc.otpHash, 'hex');
    const actualBuf = Buffer.from(Otp.hashCode(candidateOtp), 'hex');
    const isMatch =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!isMatch) {
      const updated = await Otp.findByIdAndUpdate(
        otpDoc._id,
        { $inc: { attempts: 1 } },
        { new: true }
      );
      const remaining = Math.max(0, updated.maxAttempts - updated.attempts);
      if (remaining === 0) {
        await Otp.findByIdAndUpdate(otpDoc._id, { $set: { usedAt: new Date() } });
        return res.status(429).json({
          success: false,
          message: 'Maximum OTP verification attempts exceeded. Please request a new code.',
        });
      }
      return res.status(400).json({
        success: false,
        message: `Invalid OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        remainingAttempts: remaining,
      });
    }

    // Atomically mark OTP used so concurrent/replay requests cannot reuse it
    const claimed = await Otp.findOneAndUpdate(
      { _id: otpDoc._id, usedAt: null },
      { $set: { usedAt: new Date() } },
      { new: true }
    );

    if (!claimed) {
      return res.status(400).json({
        success: false,
        message: 'This OTP has already been used. Please request a new code.',
      });
    }

    const user = await User.findOne({ email: normalizedEmail })
      .populate('assignedOffice', 'name officeCode address city category status isActive');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User account not found',
      });
    }

    if (user.accountStatus === 'INACTIVE' || user.accountStatus === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'Account has been deactivated. Contact support.',
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken(user);

    await recordAuditLog({
      actor: user,
      officeId: user.assignedOffice || null,
      action: 'EMAIL_OTP_LOGIN',
      entityType: 'User',
      entityId: user._id,
      summary: `${user.email} signed in via Email OTP`,
    });

    res.status(200).json({
      success: true,
      message: 'Signed in successfully with Email OTP',
      data: {
        user: user.toJSON(),
        token,
      },
    });
  } catch (error) {
    next(error);
  }
}

