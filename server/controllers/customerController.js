import {
  sendPhoneVerificationOtp,
  verifyPhoneVerificationOtp,
  updateCustomerPhoneNumber,
  updateCustomerVoiceConsent,
} from '../services/phoneVerificationService.js';

/**
 * POST /api/customer/phone/send-otp
 */
export async function sendCustomerPhoneOtp(req, res, next) {
  try {
    const { phoneNumber = null, phone = null, countryCode = '+91' } = req.body || {};
    const result = await sendPhoneVerificationOtp(req.user._id, phoneNumber || phone, countryCode);
    return res.status(result.statusCode).json({
      success: result.ok,
      message: result.message,
      ...(result.code ? { code: result.code } : {}),
      ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/customer/phone/verify-otp
 */
export async function verifyCustomerPhoneOtp(req, res, next) {
  try {
    const { otp } = req.body || {};
    const result = await verifyPhoneVerificationOtp(req.user._id, otp);
    return res.status(result.statusCode).json({
      success: result.ok,
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/customer/phone
 */
export async function updateCustomerPhone(req, res, next) {
  try {
    const { phoneNumber = '', phone = '', countryCode = '+91' } = req.body || {};
    const result = await updateCustomerPhoneNumber(req.user._id, phoneNumber || phone, countryCode);
    return res.status(result.statusCode).json({
      success: result.ok,
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/customer/voice-consent
 */
export async function updateCustomerConsent(req, res, next) {
  try {
    const { voiceReminderConsent, enabled } = req.body || {};
    const flag = voiceReminderConsent !== undefined ? voiceReminderConsent : enabled;
    if (typeof flag !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'Boolean voiceReminderConsent field is required.',
      });
    }
    const result = await updateCustomerVoiceConsent(req.user._id, flag);
    return res.status(result.statusCode).json({
      success: result.ok,
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    });
  } catch (error) {
    next(error);
  }
}
