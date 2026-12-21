import mongoose from 'mongoose';
import { CHAT_IMAGE_TYPES } from './ChatImage.js';

const uploadedImageSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', default: null },
    mimeType: { type: String, enum: CHAT_IMAGE_TYPES, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

uploadedImageSchema.index({ post: 1 });

export const UploadedImage =
  mongoose.models.UploadedImage || mongoose.model('UploadedImage', uploadedImageSchema);
export default UploadedImage;
