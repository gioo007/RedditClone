import mongoose from 'mongoose';

export const MAX_MESSAGE_LENGTH = 2000;

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: MAX_MESSAGE_LENGTH,
    },
    clientId: { type: String, required: true, minlength: 8, maxlength: 64 },
    deletedAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

messageSchema.index({ conversation: 1, createdAt: -1, _id: -1 });
messageSchema.index({ sender: 1, clientId: 1 }, { unique: true });

export const Message = mongoose.models.Message || mongoose.model('Message', messageSchema);
export default Message;
