import crypto from 'crypto';
import mongoose from 'mongoose';

const otpSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: false,
      trim: true,
      lowercase: true,
      index: true,
    },
    phoneNumber: {
      type: String,
      required: false,
      trim: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    purpose: {
      type: String,
      enum: ['LOGIN', 'PHONE_VERIFY'],
      default: 'LOGIN',
      index: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
      min: 1,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    resendCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastSentAt: {
      type: Date,
      default: Date.now,
    },
    requestCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    windowStartedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

otpSchema.index({ email: 1, purpose: 1, createdAt: -1 });
otpSchema.index({ phoneNumber: 1, purpose: 1, createdAt: -1 });

otpSchema.statics.hashCode = function hashCode(code) {
  return crypto.createHash('sha256').update(String(code || '').trim()).digest('hex');
};

otpSchema.statics.generateNumericCode = function generateNumericCode(length = 6) {
  const min = 10 ** (length - 1);
  const max = 10 ** length;
  return String(crypto.randomInt(min, max));
};

const Otp = mongoose.model('Otp', otpSchema);
export default Otp;
