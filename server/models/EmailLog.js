import mongoose from 'mongoose';

const emailLogSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    token: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Token',
      required: false,
      default: null,
      index: true,
    },
    office: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      default: null,
      index: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
      index: true,
    },
    notificationType: {
      type: String,
      enum: [
        'TOKEN_BOOKED',
        'TOKEN_APPROACHING',
        'TOKEN_CALLED',
        'TOKEN_RECALLED',
        'TOKEN_SERVING',
        'TOKEN_SKIPPED',
        'TOKEN_COMPLETED',
        'TOKEN_CANCELLED',
        'WELCOME_EMAIL',
        'EMAIL_OTP',
        'ACCOUNT_INVITE',
        'ACCESS_RESET',
      ],
      required: true,
      index: true,
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    subject: {
      type: String,
      trim: true,
      default: '',
    },
    deliveryStatus: {
      type: String,
      enum: [
        'PENDING',
        'SENT',
        'FAILED',
        'SKIPPED_NO_EMAIL',
        'SKIPPED_INVALID_EMAIL',
        'SKIPPED_SMTP_UNCONFIGURED',
      ],
      default: 'PENDING',
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    messageId: {
      type: String,
      trim: true,
      default: '',
    },
    errorMessage: {
      type: String,
      trim: true,
      default: '',
    },
    sentAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

emailLogSchema.index({ office: 1, createdAt: -1 });
emailLogSchema.index({ token: 1, notificationType: 1 });

const EmailLog = mongoose.model('EmailLog', emailLogSchema);
export default EmailLog;
