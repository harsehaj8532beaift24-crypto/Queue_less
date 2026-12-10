import mongoose from 'mongoose';

const staffSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Staff name is required'],
      trim: true,
      maxlength: [100, 'Staff name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Staff email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    office: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: [true, 'Assigned office is required'],
      index: true,
    },
    assignedCounter: {
      type: String,
      trim: true,
      default: '',
    },
    assignedCounterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Counter',
      default: null,
    },
    assignedServices: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Service',
      },
    ],
    specialization: {
      type: String,
      trim: true,
      default: '',
    },
    isDoctor: {
      type: Boolean,
      default: false,
    },
    role: {
      type: String,
      enum: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'DOCTOR'],
      default: 'OFFICE_STAFF',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ON_BREAK', 'OFFLINE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

staffSchema.index({ office: 1, status: 1 });

const Staff = mongoose.model('Staff', staffSchema);
export default Staff;
