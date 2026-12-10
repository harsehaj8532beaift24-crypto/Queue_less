import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { normalizeRole } from '../utils/roles.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide user name'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,10})+$/,
        'Please provide a valid email address',
      ],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false, // Never return in standard queries
    },
    role: {
      type: String,
      enum: [
        'CUSTOMER',
        'OFFICE_STAFF',
        'HOSPITAL_STAFF',
        'OFFICE_ADMIN',
        'HOSPITAL_ADMIN',
        'SUPER_ADMIN',
        'customer',
        'staff',
        'admin',
      ],
      default: 'CUSTOMER',
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    phoneNumber: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    phoneCountryCode: {
      type: String,
      trim: true,
      default: '+91',
    },
    phoneVerified: {
      type: Boolean,
      default: false,
      index: true,
    },
    phoneVerifiedAt: {
      type: Date,
      default: null,
    },
    voiceReminderConsent: {
      type: Boolean,
      default: false,
      index: true,
    },
    voiceReminderConsentAt: {
      type: Date,
      default: null,
    },
    voiceReminderOptOutAt: {
      type: Date,
      default: null,
    },
    accountStatus: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      index: true,
    },
    assignedOffice: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      default: null,
      index: true,
    },
    assignedCounter: {
      type: String,
      trim: true,
      default: '',
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    resetPasswordToken: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ assignedOffice: 1, role: 1 });

userSchema.pre('save', function (next) {
  if (this.isModified('phoneNumber') && this.phoneNumber) {
    this.phone = this.phoneNumber;
  } else if (this.isModified('phone') && this.phone && !this.phoneNumber) {
    this.phoneNumber = this.phone;
  }
  next();
});

// Method to verify password against bcrypt hash
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Helper to get normalized enterprise role
userSchema.methods.getNormalizedRole = function () {
  return normalizeRole(this.role);
};

// Static helper to generate hash
userSchema.statics.hashPassword = async function (plainPassword) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plainPassword, salt);
};

// Transform to remove sensitive fields from JSON responses
userSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.passwordHash;
  delete obj.resetPasswordToken;
  delete obj.resetPasswordExpires;
  obj.normalizedRole = normalizeRole(obj.role);
  return obj;
};

const User = mongoose.model('User', userSchema);
export default User;
