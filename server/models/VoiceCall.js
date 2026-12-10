import crypto from 'crypto';
import mongoose from 'mongoose';

const transcriptEntrySchema = new mongoose.Schema(
  {
    speaker: {
      type: String,
      enum: ['AI', 'CUSTOMER', 'SYSTEM'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      maxlength: 1000,
    },
    intent: {
      type: String,
      default: '',
    },
    confidence: {
      type: Number,
      default: null,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const voiceCallSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
      default: () => `VC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      index: true,
    },
    tokenId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Token',
      required: [true, 'Token reference is required'],
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer reference is required'],
      index: true,
    },
    officeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: [true, 'Office reference is required'],
      index: true,
    },
    phoneNumber: {
      type: String,
      required: [true, 'Verified phone number is required'],
      trim: true,
    },
    provider: {
      type: String,
      default: 'twilio',
      trim: true,
    },
    providerCallId: {
      type: String,
      default: '',
      index: true,
    },
    callStatus: {
      type: String,
      enum: [
        'QUEUED',
        'INITIATED',
        'RINGING',
        'ANSWERED',
        'IN_PROGRESS',
        'COMPLETED',
        'NO_ANSWER',
        'BUSY',
        'FAILED',
        'CANCELLED',
      ],
      default: 'QUEUED',
      index: true,
    },
    callInitiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    callType: {
      type: String,
      enum: ['MANUAL', 'BOOKING_CONFIRM', 'PRE_APPOINTMENT', 'TOKEN_APPROACHING', 'RETRY'],
      default: 'MANUAL',
    },
    callStartTime: {
      type: Date,
      default: null,
    },
    callEndTime: {
      type: Date,
      default: null,
    },
    duration: {
      type: Number,
      default: 0,
      min: 0,
    },
    conversationTranscript: {
      type: [transcriptEntrySchema],
      default: [],
    },
    detectedIntent: {
      type: String,
      enum: [
        'NONE',
        'RECIPIENT_CONFIRMED',
        'WRONG_PERSON',
        'ARRIVAL_CONFIRMED',
        'RUNNING_LATE',
        'UNABLE_TO_ATTEND',
        'REPEAT_DETAILS',
        'CANCEL_REQUEST',
        'CANCEL_CONFIRMED',
        'RESCHEDULE_REQUEST',
        'UNCLEAR',
        'NO_RESPONSE',
      ],
      default: 'NONE',
    },
    arrivalConfirmation: {
      type: String,
      enum: ['PENDING', 'CONFIRMED', 'RUNNING_LATE', 'UNABLE_TO_ATTEND', 'NOT_CONFIRMED'],
      default: 'PENDING',
    },
    expectedDelayMinutes: {
      type: Number,
      default: null,
      min: 0,
    },
    callOutcome: {
      type: String,
      default: '',
      trim: true,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    parentCallId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VoiceCall',
      default: null,
    },
    errorMessage: {
      type: String,
      default: '',
      trim: true,
    },
    consentSnapshot: {
      phoneVerified: { type: Boolean, required: true },
      voiceReminderConsent: { type: Boolean, required: true },
      voiceReminderConsentAt: { type: Date, default: null },
      capturedAt: { type: Date, default: Date.now },
    },
    recipientVerified: {
      type: Boolean,
      default: false,
    },
    pendingCancellationConfirm: {
      type: Boolean,
      default: false,
    },
    unclearAttempts: {
      type: Number,
      default: 0,
    },
    webhookEventIds: {
      type: [String],
      default: [],
    },
    transcriptExpiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate active calls for the same booking simultaneously
voiceCallSchema.index(
  { tokenId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      callStatus: { $in: ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS'] },
    },
  }
);

voiceCallSchema.index({ officeId: 1, createdAt: -1 });
voiceCallSchema.index({ officeId: 1, callStatus: 1, createdAt: -1 });
voiceCallSchema.index({ customerId: 1, createdAt: -1 });

const VoiceCall = mongoose.model('VoiceCall', voiceCallSchema);
export default VoiceCall;
