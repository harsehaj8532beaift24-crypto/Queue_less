import express from 'express';
import {
  register,
  login,
  officeLogin,
  logout,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  getDemoAccounts,
  requestEmailOtp,
  verifyEmailOtp,
} from '../controllers/authController.js';
import { verifyToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

const authAttemptLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please try again later.',
});

const otpBurstLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many OTP requests from this network. Please wait before trying again.',
});

router.post('/register', authAttemptLimiter, register);
router.post('/login', authAttemptLimiter, login);
router.post('/office-login', authAttemptLimiter, officeLogin);
router.post('/otp/request', otpBurstLimiter, requestEmailOtp);
router.post('/otp/verify', authAttemptLimiter, verifyEmailOtp);
router.post('/logout', logout);
router.get('/me', verifyToken, getMe);
router.patch('/profile', verifyToken, updateProfile);
router.post('/change-password', verifyToken, changePassword);
router.post('/forgot-password', authAttemptLimiter, forgotPassword);
router.post('/reset-password', authAttemptLimiter, resetPassword);
router.get('/demo-accounts', getDemoAccounts);

export default router;
