import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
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
      default: null,
    },
    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      default: null,
    },
    type: {
      type: String,
      enum: [
        'TOKEN_CREATED',
        'QUEUE_UPDATE',
        'CALLING_NOW',
        'TOKEN_CALLED',
        'TOKEN_RECALLED',
        'SERVING_NOW',
        'TOKEN_COMPLETED',
        'TOKEN_SKIPPED',
        'TOKEN_CANCELLED',
        'PRIORITY_APPROVED',
        'PRIORITY_REJECTED',
        'VOICE_ARRIVAL_CONFIRMED',
        'VOICE_RUNNING_LATE',
        'VOICE_UNABLE_TO_ATTEND',
        'VOICE_CALL_FAILED',
        'SMS_REMINDER',
        'OFFICE_ALERT',
        'SYSTEM',
      ],
      default: 'QUEUE_UPDATE',
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });

const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
