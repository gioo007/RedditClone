import mongoose from 'mongoose';

export const CHAT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const chatImageSchema = new mongoose.Schema(
  {
    message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', required: true },
    mimeType: { type: String, enum: CHAT_IMAGE_TYPES, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

chatImageSchema.index({ message: 1 }, { unique: true });

export const ChatImage = mongoose.models.ChatImage || mongoose.model('ChatImage', chatImageSchema);
export default ChatImage;
