import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema(
  {
    office: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: [true, 'Counter must belong to an office'],
      index: true,
    },
    counterNumber: {
      type: Number,
      required: [true, 'Counter number is required'],
      min: 1,
    },
    name: {
      type: String,
      required: [true, 'Counter name is required'],
      trim: true,
    },
    assignedStaff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    assignedStaffUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignedService: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null,
    },
    status: {
      type: String,
      enum: ['OPEN', 'PAUSED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    currentToken: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Token',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

counterSchema.index({ office: 1, counterNumber: 1 }, { unique: true });
counterSchema.index({ office: 1, status: 1 });

const Counter = mongoose.model('Counter', counterSchema);
export default Counter;
