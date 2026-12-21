import mongoose from 'mongoose';

const passwordResetCodeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    purpose: {
      type: String,
      enum: ['forgot', 'change'],
      required: true,
    },
    codeHash: {
      type: String,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

passwordResetCodeSchema.index({ userId: 1, purpose: 1, createdAt: -1 });

export const PasswordResetCode =
  mongoose.models.PasswordResetCode ||
  mongoose.model('PasswordResetCode', passwordResetCodeSchema);
export default PasswordResetCode;
