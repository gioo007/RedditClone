import mongoose from 'mongoose';

export const CONVERSATION_STATUSES = ['pending', 'accepted', 'ignored'];
export const CONVERSATION_TYPES = ['direct', 'group'];
export const MAX_GROUP_SIZE = 20;
export const MAX_GROUP_NAME_LENGTH = 50;

function pairKeyFor(idA, idB) {
  return [String(idA), String(idB)].sort().join(':');
}

const lastMessageSchema = new mongoose.Schema(
  {
    body: { type: String, default: '' },
    image: { type: Boolean, default: false },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: null },
  },
  { _id: false }
);

const inviteSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

function isGroupDocument() {
  return this.type === 'group';
}

const conversationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: CONVERSATION_TYPES, default: 'direct' },
    name: { type: String, trim: true, maxlength: MAX_GROUP_NAME_LENGTH, required: isGroupDocument },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: isGroupDocument },
    invites: { type: [inviteSchema], default: [] },
    ignoredBy: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      validate: {
        validator(value) {
          if (!Array.isArray(value)) return false;
          if (this.type === 'group') return value.length >= 1 && value.length <= MAX_GROUP_SIZE;
          return value.length === 2;
        },
        message: 'A chat needs exactly two participants, and a group 1 to 20',
      },
    },
    pairKey: { type: String, required: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: CONVERSATION_STATUSES, default: 'pending' },
    lastMessage: { type: lastMessageSchema, default: () => ({}) },
    lastMessageAt: { type: Date, default: Date.now },
    unreadCounts: { type: Map, of: Number, default: {} },
  },
  { timestamps: true, versionKey: false }
);

conversationSchema.pre('validate', function setPairKey(next) {
  if (this.type !== 'group' && Array.isArray(this.participants) && this.participants.length === 2) {
    const ids = this.participants.map((p) => String(p?._id || p)).sort();
    this.participants = ids;
    this.pairKey = pairKeyFor(ids[0], ids[1]);
  }
  next();
});

conversationSchema.statics.pairKeyFor = pairKeyFor;

conversationSchema.index({ pairKey: 1 }, { unique: true });
conversationSchema.index({ participants: 1, lastMessageAt: -1, _id: -1 });
conversationSchema.index({ 'invites.user': 1, lastMessageAt: -1, _id: -1 });

export const Conversation =
  mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
export default Conversation;
