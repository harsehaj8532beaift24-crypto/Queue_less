import mongoose from 'mongoose';

const businessSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Office / Business name is required'],
      trim: true,
      maxlength: [120, 'Name cannot exceed 120 characters'],
    },
    officeCode: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: ['hospital', 'bank', 'salon', 'govt', 'cafeteria', 'other'],
      default: 'other',
      index: true,
    },
    categoryName: {
      type: String,
      default: '',
    },
    address: {
      type: String,
      required: [true, 'Address is required'],
      trim: true,
    },
    city: {
      type: String,
      required: [true, 'City is required'],
      trim: true,
      default: 'Metro City',
      index: true,
    },
    state: {
      type: String,
      trim: true,
      default: '',
    },
    pincode: {
      type: String,
      trim: true,
      default: '',
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    contactPhone: {
      type: String,
      trim: true,
      default: '',
    },
    contactDetails: {
      email: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      website: { type: String, trim: true, default: '' },
    },
    numberOfCounters: {
      type: Number,
      default: 4,
      min: [1, 'Office must have at least 1 counter'],
    },
    officeAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    rating: {
      type: Number,
      default: 4.5,
      min: 0,
      max: 5,
    },
    reviewsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    image: {
      type: String,
      default: '',
    },
    openHours: {
      type: String,
      default: '09:00 AM - 06:00 PM',
    },
    operatingHours: {
      type: String,
      default: '09:00 AM - 06:00 PM',
    },
    peakHours: {
      type: [String],
      default: ['10:00 AM - 12:30 PM', '04:00 PM - 06:30 PM'],
    },
    aiTip: {
      type: String,
      default: 'Queue velocity is optimal during mid-day hours.',
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'MAINTENANCE'],
      default: 'ACTIVE',
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    voiceCallSettings: {
      autoCallAfterBooking: { type: Boolean, default: false },
      autoCallBeforeAppointment: { type: Boolean, default: false },
      autoCallWhenApproaching: { type: Boolean, default: false },
      reminderMinutesBefore: { type: Number, default: 30, min: 5, max: 180 },
      approachingPositionThreshold: { type: Number, default: 2, min: 1, max: 10 },
      maxRetryAttempts: { type: Number, default: 2, min: 0, max: 3 },
      minRetryIntervalMinutes: { type: Number, default: 30, min: 5, max: 240 },
      callingHoursStart: { type: String, default: '09:00', trim: true },
      callingHoursEnd: { type: String, default: '20:00', trim: true },
      retryOnNoAnswer: { type: Boolean, default: true },
      retryOnBusy: { type: Boolean, default: true },
      retryOnFailed: { type: Boolean, default: false },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Keep operatingHours <-> openHours and status <-> isActive synchronized
businessSchema.pre('save', function (next) {
  if (this.operatingHours && !this.openHours) {
    this.openHours = this.operatingHours;
  } else if (this.openHours && !this.operatingHours) {
    this.operatingHours = this.openHours;
  }
  if (this.isModified('status')) {
    this.isActive = this.status === 'ACTIVE';
  } else if (this.isModified('isActive')) {
    this.status = this.isActive ? 'ACTIVE' : 'INACTIVE';
  }
  if (this.contactEmail && (!this.contactDetails || !this.contactDetails.email)) {
    this.contactDetails = { ...(this.contactDetails || {}), email: this.contactEmail };
  }
  if (this.contactPhone && (!this.contactDetails || !this.contactDetails.phone)) {
    this.contactDetails = { ...(this.contactDetails || {}), phone: this.contactPhone };
  }
  next();
});

// Virtual for available services
businessSchema.virtual('services', {
  ref: 'Service',
  localField: '_id',
  foreignField: 'business',
});

// Virtual for queues
businessSchema.virtual('queues', {
  ref: 'Queue',
  localField: '_id',
  foreignField: 'business',
});

// Virtual for counters
businessSchema.virtual('counters', {
  ref: 'Counter',
  localField: '_id',
  foreignField: 'office',
});

// Text index for search
businessSchema.index({ name: 'text', address: 'text', city: 'text', officeCode: 'text' });

const Business = mongoose.model('Business', businessSchema);
export default Business;
