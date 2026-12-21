import mongoose from 'mongoose';

export const FEEDBACK_CATEGORIES = ['bug', 'feature', 'other'];
export const FEEDBACK_STATUSES = ['open', 'reviewed', 'resolved'];

const feedbackSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: FEEDBACK_CATEGORIES,
      required: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    pageUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: '',
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: FEEDBACK_STATUSES,
      default: 'open',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

feedbackSchema.index({ createdAt: -1 });
feedbackSchema.index({ status: 1, createdAt: -1 });

export const Feedback = mongoose.models.Feedback || mongoose.model('Feedback', feedbackSchema);
export default Feedback;
