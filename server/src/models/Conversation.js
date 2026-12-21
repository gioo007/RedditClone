import mongoose from 'mongoose';

export const CONVERSATION_STATUSES = ['pending', 'accepted', 'ignored'];

function pairKeyFor(idA, idB) {
  return [String(idA), String(idB)].sort().join(':');
}

const lastMessageSchema = new mongoose.Schema(
  {
    body: { type: String, default: '' },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: null },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      validate: {
        validator: (value) => Array.isArray(value) && value.length === 2,
        message: 'A conversation must have exactly two participants',
      },
    },
    // "<smallerId>:<largerId>": one conversation per pair of users, enforced by a unique index.
    pairKey: { type: String, required: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: CONVERSATION_STATUSES, default: 'pending' },
    lastMessage: { type: lastMessageSchema, default: () => ({}) },
    lastMessageAt: { type: Date, default: Date.now },
    // Unread message count per participant, keyed by user id.
    unreadCounts: { type: Map, of: Number, default: {} },
  },
  { timestamps: true, versionKey: false }
);

conversationSchema.pre('validate', function setPairKey(next) {
  if (Array.isArray(this.participants) && this.participants.length === 2) {
    const ids = this.participants.map((p) => String(p?._id || p)).sort();
    this.participants = ids;
    this.pairKey = pairKeyFor(ids[0], ids[1]);
  }
  next();
});

conversationSchema.statics.pairKeyFor = pairKeyFor;

conversationSchema.index({ pairKey: 1 }, { unique: true });
conversationSchema.index({ participants: 1, lastMessageAt: -1, _id: -1 });

export const Conversation =
  mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
export default Conversation;
