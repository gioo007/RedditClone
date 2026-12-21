import mongoose from 'mongoose';

export const MAX_MESSAGE_LENGTH = 2000;
export const ALLOWED_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍', '🔥'];

const messageImageSchema = new mongoose.Schema(
  {
    width: { type: Number, required: true },
    height: { type: Number, required: true },
  },
  { _id: false }
);

const recipientSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
  },
  { _id: false }
);

const messageReactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    emoji: { type: String, required: true, enum: ALLOWED_REACTIONS },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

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
      default: '',
      required() {
        return !this.image;
      },
      trim: true,
      maxlength: MAX_MESSAGE_LENGTH,
    },
    image: { type: messageImageSchema, default: null },
    replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    reactions: { type: [messageReactionSchema], default: [] },
    clientId: { type: String, required: true, minlength: 8, maxlength: 64 },
    deletedAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
    recipients: { type: [recipientSchema], default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

messageSchema.index({ conversation: 1, createdAt: -1, _id: -1 });
messageSchema.index({ sender: 1, clientId: 1 }, { unique: true });

export const Message = mongoose.models.Message || mongoose.model('Message', messageSchema);
export default Message;
