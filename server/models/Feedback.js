import mongoose from 'mongoose';

const feedbackSchema = new mongoose.Schema(
  {
    token: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Token',
      default: null,
      index: true,
    },
    office: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: [true, 'Office reference is required'],
      index: true,
    },
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      default: null,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    customerName: {
      type: String,
      trim: true,
      default: 'Anonymous',
    },
    rating: {
      type: Number,
      required: [true, 'Rating is required'],
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    category: {
      type: String,
      enum: ['WAIT_TIME', 'STAFF_BEHAVIOR', 'FACILITY', 'OVERALL'],
      default: 'OVERALL',
    },
  },
  {
    timestamps: true,
  }
);

feedbackSchema.index({ office: 1, createdAt: -1 });

const Feedback = mongoose.model('Feedback', feedbackSchema);
export default Feedback;
