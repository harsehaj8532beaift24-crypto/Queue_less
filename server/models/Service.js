import mongoose from 'mongoose';

const serviceSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: [true, 'Service must belong to an office'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Service/Department name is required'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    prefix: {
      type: String,
      required: [true, 'Token prefix is required'],
      trim: true,
      uppercase: true,
      maxlength: 10,
    },
    averageServiceMinutes: {
      type: Number,
      required: [true, 'Average service duration is required'],
      min: [1, 'Service duration must be at least 1 minute'],
      default: 10,
    },
    availability: {
      type: String,
      enum: ['AVAILABLE', 'UNAVAILABLE', 'PAUSED'],
      default: 'AVAILABLE',
      index: true,
    },
    assignedStaff: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Staff',
      },
    ],
    tokenConfig: {
      prefix: { type: String, trim: true, uppercase: true, default: '' },
      startNumber: { type: Number, default: 100, min: 1 },
      maxDailyTokens: { type: Number, default: 500, min: 1 },
      priorityEnabled: { type: Boolean, default: true },
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

serviceSchema.pre('save', function (next) {
  if (!this.tokenConfig || !this.tokenConfig.prefix) {
    this.tokenConfig = {
      ...(this.tokenConfig || {}),
      prefix: this.prefix,
    };
  }
  if (this.isModified('availability')) {
    this.isActive = this.availability === 'AVAILABLE';
  } else if (this.isModified('isActive')) {
    this.availability = this.isActive ? 'AVAILABLE' : 'UNAVAILABLE';
  }
  next();
});

serviceSchema.virtual('office').get(function () {
  return this.business;
});

serviceSchema.index({ business: 1, prefix: 1 });
serviceSchema.index({ business: 1, isActive: 1 });

const Service = mongoose.model('Service', serviceSchema);
export default Service;
