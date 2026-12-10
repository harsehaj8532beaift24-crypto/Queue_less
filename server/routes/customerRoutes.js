import express from 'express';
import { verifyToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import {
  sendCustomerPhoneOtp,
  verifyCustomerPhoneOtp,
  updateCustomerPhone,
  updateCustomerConsent,
} from '../controllers/customerController.js';

const router = express.Router();

const phoneOtpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many phone verification requests. Please try again later.',
});

router.use(verifyToken);

router.post('/phone/send-otp', phoneOtpLimiter, sendCustomerPhoneOtp);
router.post('/phone/verify-otp', phoneOtpLimiter, verifyCustomerPhoneOtp);
router.patch('/phone', updateCustomerPhone);
router.patch('/voice-consent', updateCustomerConsent);

export default router;
