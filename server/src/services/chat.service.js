import mongoose from 'mongoose';
import { ChatImage } from '../models/ChatImage.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { emitToUser, isUserOnline } from '../realtime/socket.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeChatImage } from '../utils/chatImage.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';

const DUPLICATE_KEY_ERROR = 11000;
const REOPEN_RACE = 'CHAT_REOPEN_RACE';
const USER_FIELDS = '_id username displayName avatarUrl';
const REPLY_POPULATE = { path: 'replyTo', select: '_id sender body image deletedAt' };

function idOf(value) {
  return String(value?._id || value);
}

function idempotencyConflict() {
  return new ApiError(
    409,
    'IDEMPOTENCY_CONFLICT',
    'This clientId was already used for a different conversation'
  );
}

function notAccepted() {
  return new ApiError(403, 'CHAT_NOT_ACCEPTED', 'This chat request has not been accepted yet');
}

function conversationNotFound() {
  return ApiError.notFound('Conversation not found');
}

function readUnread(conversation, userId) {
  const counts = conversation.unreadCounts;
  if (!counts) return 0;
  if (counts instanceof Map) return counts.get(String(userId)) || 0;
  return counts[String(userId)] || 0;
}

function toUserView(user) {
  if (!user || !user.username) return null;
  return {
    _id: idOf(user),
    username: user.username,
    displayName: user.displayName || '',
    avatarUrl: user.avatarUrl || '',
  };
}

export function toConversationView(conversation, viewerId) {
  const viewer = String(viewerId);
  const other = conversation.participants.find((p) => idOf(p) !== viewer);
  const isRequester = idOf(conversation.requestedBy) === viewer;
  const status = conversation.status === 'ignored' && isRequester ? 'pending' : conversation.status;
  const last = conversation.lastMessage;

  return {
    _id: idOf(conversation),
    status,
    isRequester,
    otherUser: toUserView(other),
    lastMessage:
      last && last.createdAt
        ? {
            body: last.body,
            sender: idOf(last.sender),
            createdAt: last.createdAt,
            image: Boolean(last.image),
            deleted: !last.body && !last.image,
          }
        : null,
    lastMessageAt: conversation.lastMessageAt,
    unreadCount: readUnread(conversation, viewer),
    createdAt: conversation.createdAt,
  };
}

function receiptOf(message) {
  if (message.readAt) return 'seen';
  if (message.deliveredAt) return 'delivered';
  return 'sent';
}

function toReplyView(reply) {
  if (!reply || typeof reply !== 'object' || !reply.sender) return null;
  const deleted = Boolean(reply.deletedAt);
  return {
    _id: idOf(reply),
    sender: idOf(reply.sender),
    body: deleted ? '' : reply.body || '',
    image: Boolean(reply.image) && !deleted,
    deleted,
  };
}

function toReactionsView(message) {
  if (message.deletedAt || !Array.isArray(message.reactions)) return [];
  return message.reactions.map((r) => ({
    user: idOf(r.user),
    emoji: r.emoji,
  }));
}

export function toMessageView(message, viewerId = null) {
  const view = {
    _id: idOf(message),
    conversation: idOf(message.conversation),
    sender: idOf(message.sender),
    body: message.deletedAt ? '' : message.body,
    image:
      message.image && !message.deletedAt
        ? { width: message.image.width, height: message.image.height }
        : null,
    replyTo: toReplyView(message.replyTo),
    reactions: toReactionsView(message),
    clientId: message.clientId,
    createdAt: message.createdAt,
    deleted: Boolean(message.deletedAt),
    edited: Boolean(message.editedAt) && !message.deletedAt,
  };
  if (viewerId && idOf(message.sender) === String(viewerId)) view.receipt = receiptOf(message);
  return view;
}

function emitReceipts(senderId, conversationId, messageIds, receipt) {
  if (messageIds.length === 0) return;
  emitToUser(String(senderId), 'chat:receipts', {
    conversationId: String(conversationId),
    receipts: messageIds.map((id) => ({ messageId: String(id), receipt })),
  });
}

export async function loadConversationFor(userId, conversationId) {
  if (!mongoose.isValidObjectId(conversationId)) throw conversationNotFound();
  const conversation = await Conversation.findOne({
    _id: conversationId,
    participants: userId,
  }).populate('participants', USER_FIELDS);
  if (!conversation) throw conversationNotFound();
  return conversation;
}

async function markDeliveredIfOnline(message, recipientId) {
  if (!(await isUserOnline(recipientId))) return;
  const at = new Date();
  await Message.updateOne({ _id: message._id, deliveredAt: null }, { $set: { deliveredAt: at } });
  message.deliveredAt = at;
}

async function markMessagesSeen(conversationId, userId) {
  const unseen = await Message.find({
    conversation: conversationId,
    sender: { $ne: userId },
    readAt: null,
  }).select('_id sender');
  if (unseen.length === 0) return;
  const now = new Date();
  const ids = unseen.map((m) => m._id);
  await Message.updateMany({ _id: { $in: ids }, readAt: null }, [
    { $set: { readAt: now, deliveredAt: { $ifNull: ['$deliveredAt', now] } } },
  ]);
  emitReceipts(unseen[0].sender, conversationId, ids, 'seen');
}

async function withTransaction(work) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

async function emitConversationToParticipants(conversationId, userIds) {
  const conversation = await Conversation.findById(conversationId).populate(
    'participants',
    USER_FIELDS
  );
  if (!conversation) return;
  for (const userId of userIds) {
    emitToUser(String(userId), 'chat:conversation', {
      conversation: toConversationView(conversation, userId),
    });
  }
}

export async function getUnreadSummary(userId) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const [accepted, requests] = await Promise.all([
    Conversation.find({ participants: userObjectId, status: 'accepted' })
      .select('unreadCounts')
      .lean(),
    Conversation.countDocuments({
      participants: userObjectId,
      status: 'pending',
      requestedBy: { $ne: userObjectId },
    }),
  ]);
  const chats = accepted.reduce((sum, c) => sum + readUnread(c, userId), 0);
  return { chats, requests };
}

export async function emitUnread(userId) {
  emitToUser(String(userId), 'chat:unread', await getUnreadSummary(userId));
}

export async function startConversation({ userId, username, body, clientId }) {
  const recipient = await User.findOne({ username: String(username).toLowerCase() }).select(
    USER_FIELDS
  );
  if (!recipient) throw ApiError.notFound('User not found');
  if (idOf(recipient) === String(userId)) {
    throw ApiError.badRequest('You cannot chat with yourself');
  }

  const pairKey = Conversation.pairKeyFor(userId, recipient._id);

  async function resolveExisting() {
    const [prior, existing] = await Promise.all([
      Message.findOne({ sender: userId, clientId }),
      Conversation.findOne({ pairKey }).populate('participants', USER_FIELDS),
    ]);
    if (prior) {
      if (!existing || idOf(prior.conversation) !== idOf(existing)) throw idempotencyConflict();
      return {
        conversation: toConversationView(existing, userId),
        message: toMessageView(prior, userId),
        created: false,
      };
    }
    if (
      existing &&
      existing.status === 'ignored' &&
      idOf(existing.requestedBy) !== String(userId)
    ) {
      return { reopen: existing };
    }
    if (existing) {
      return { conversation: toConversationView(existing, userId), message: null, created: false };
    }
    return null;
  }

  const existing = await resolveExisting();
  if (existing && !existing.reopen) return existing;

  const reopening = Boolean(existing?.reopen);
  const conversationId = reopening ? existing.reopen._id : new mongoose.Types.ObjectId();
  const recipientId = idOf(recipient);
  let message;
  try {
    await withTransaction(async (session) => {
      [message] = await Message.create(
        [{ conversation: conversationId, sender: userId, body, clientId }],
        { session }
      );
      const lastMessage = { body: message.body, sender: userId, createdAt: message.createdAt };
      if (reopening) {
        const result = await Conversation.updateOne(
          { _id: conversationId, status: 'ignored', requestedBy: { $ne: userId } },
          {
            $set: {
              status: 'pending',
              requestedBy: userId,
              lastMessage,
              lastMessageAt: message.createdAt,
              [`unreadCounts.${recipientId}`]: 1,
            },
          },
          { session }
        );
        if (result.modifiedCount !== 1) throw new Error(REOPEN_RACE);
        return;
      }
      await Conversation.create(
        [
          {
            _id: conversationId,
            participants: [userId, recipientId],
            requestedBy: userId,
            status: 'pending',
            lastMessage,
            lastMessageAt: message.createdAt,
            unreadCounts: { [recipientId]: 1 },
          },
        ],
        { session }
      );
    });
  } catch (err) {
    if (err?.code === DUPLICATE_KEY_ERROR || err?.message === REOPEN_RACE) {
      const again = await resolveExisting();
      if (again && !again.reopen) return again;
    }
    throw err;
  }

  await markDeliveredIfOnline(message, recipientId);
  await emitConversationToParticipants(conversationId, [userId, recipientId]);
  await emitUnread(recipientId);

  const conversation = await loadConversationFor(userId, conversationId);
  return {
    conversation: toConversationView(conversation, userId),
    message: toMessageView(message, userId),
    created: true,
  };
}

export async function sendMessage({
  userId,
  conversationId,
  body = '',
  image,
  replyTo = null,
  clientId,
}) {
  const conversation = await loadConversationFor(userId, conversationId);

  async function fromPrior(prior) {
    if (idOf(prior.conversation) !== idOf(conversation)) throw idempotencyConflict();
    if (prior.replyTo) await prior.populate(REPLY_POPULATE);
    return { message: toMessageView(prior, userId), created: false };
  }

  const prior = await Message.findOne({ sender: userId, clientId });
  if (prior) return fromPrior(prior);
  if (conversation.status !== 'accepted') throw notAccepted();

  let replyTargetId = null;
  if (replyTo) {
    const target = mongoose.isValidObjectId(replyTo)
      ? await Message.findOne({ _id: replyTo, conversation: conversation._id }).select('_id')
      : null;
    if (!target) throw ApiError.notFound('Reply target message not found');
    replyTargetId = target._id;
  }

  const picture = image ? decodeChatImage(image.data) : null;
  const imageSize = image ? { width: image.width, height: image.height } : null;

  const otherId = conversation.participants.map(idOf).find((id) => id !== String(userId));
  let message;
  try {
    await withTransaction(async (session) => {
      [message] = await Message.create(
        [
          {
            conversation: conversation._id,
            sender: userId,
            body,
            image: imageSize,
            replyTo: replyTargetId,
            clientId,
          },
        ],
        { session }
      );
      if (picture) await ChatImage.create([{ message: message._id, ...picture }], { session });
      await Conversation.updateOne(
        { _id: conversation._id },
        {
          $set: {
            lastMessage: {
              body: message.body,
              image: Boolean(picture),
              sender: userId,
              createdAt: message.createdAt,
            },
            lastMessageAt: message.createdAt,
          },
          $inc: { [`unreadCounts.${otherId}`]: 1 },
        },
        { session }
      );
    });
  } catch (err) {
    if (err?.code === DUPLICATE_KEY_ERROR) {
      const again = await Message.findOne({ sender: userId, clientId });
      if (again) return fromPrior(again);
    }
    throw err;
  }

  if (message.replyTo) await message.populate(REPLY_POPULATE);
  await markDeliveredIfOnline(message, otherId);
  for (const participantId of [String(userId), otherId]) {
    emitToUser(participantId, 'chat:message', {
      conversationId: idOf(conversation),
      message: toMessageView(message, participantId),
    });
  }
  await emitConversationToParticipants(conversation._id, [userId, otherId]);
  await emitUnread(otherId);

  return { message: toMessageView(message, userId), created: true };
}

async function loadMessageFor(userId, conversationId, messageId) {
  const conversation = await loadConversationFor(userId, conversationId);
  const message = mongoose.isValidObjectId(messageId)
    ? await Message.findOne({ _id: messageId, conversation: conversation._id })
    : null;
  if (!message) throw ApiError.notFound('Message not found');
  return { conversation, message, own: idOf(message.sender) === String(userId) };
}

export async function editMessage({ userId, conversationId, messageId, body }) {
  const { conversation, message, own } = await loadMessageFor(userId, conversationId, messageId);
  if (!own) throw ApiError.forbidden('You can only edit your own messages');
  if (message.deletedAt) throw ApiError.badRequest('A deleted message cannot be edited');
  if (message.body === body) {
    if (message.replyTo) await message.populate(REPLY_POPULATE);
    return { message: toMessageView(message, userId) };
  }

  const result = await Message.updateOne(
    { _id: message._id, deletedAt: null },
    { $set: { body, editedAt: new Date() } }
  );
  if (result.modifiedCount !== 1) throw ApiError.badRequest('A deleted message cannot be edited');
  const edited = await Message.findById(message._id).populate(REPLY_POPULATE);

  const previewChanged = await Conversation.updateOne(
    {
      _id: conversation._id,
      'lastMessage.sender': message.sender,
      'lastMessage.createdAt': message.createdAt,
    },
    { $set: { 'lastMessage.body': body } }
  );

  const participantIds = conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-updated', {
      conversationId: idOf(conversation),
      message: toMessageView(edited, participantId),
    });
  }
  if (previewChanged.modifiedCount === 1) {
    await emitConversationToParticipants(conversation._id, participantIds);
  }
  return { message: toMessageView(edited, userId) };
}

export async function reactToMessage({ userId, conversationId, messageId, emoji }) {
  const { conversation, message } = await loadMessageFor(userId, conversationId, messageId);
  if (conversation.status !== 'accepted') throw notAccepted();
  if (message.deletedAt) throw ApiError.badRequest('Cannot react to a deleted message');

  const actorId = String(userId);
  const existing = (message.reactions || []).find((r) => idOf(r.user) === actorId);
  const shouldRemove = emoji === null || (existing && existing.emoji === emoji);
  const now = new Date();

  let updated;
  if (shouldRemove) {
    updated = await Message.findOneAndUpdate(
      { _id: message._id, deletedAt: null },
      { $pull: { reactions: { user: userId } } },
      { new: true }
    ).populate(REPLY_POPULATE);
  } else {
    updated = await Message.findOneAndUpdate(
      { _id: message._id, deletedAt: null, 'reactions.user': userId },
      { $set: { 'reactions.$.emoji': emoji, 'reactions.$.createdAt': now } },
      { new: true }
    ).populate(REPLY_POPULATE);

    if (!updated) {
      updated = await Message.findOneAndUpdate(
        { _id: message._id, deletedAt: null, 'reactions.user': { $ne: userId } },
        { $push: { reactions: { user: userId, emoji, createdAt: now } } },
        { new: true }
      ).populate(REPLY_POPULATE);
    }

    if (!updated) {
      updated = await Message.findOneAndUpdate(
        { _id: message._id, deletedAt: null, 'reactions.user': userId },
        { $set: { 'reactions.$.emoji': emoji, 'reactions.$.createdAt': now } },
        { new: true }
      ).populate(REPLY_POPULATE);
    }
  }

  if (!updated) throw ApiError.badRequest('Cannot react to a deleted message');

  const participantIds = conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-updated', {
      conversationId: idOf(conversation),
      message: toMessageView(updated, participantId),
    });
  }
  return { message: toMessageView(updated, userId) };
}

export async function deleteMessage({ userId, conversationId, messageId }) {
  const { conversation, message, own } = await loadMessageFor(userId, conversationId, messageId);
  if (!own) throw ApiError.forbidden('You can only delete your own messages');

  let result;
  await withTransaction(async (session) => {
    result = await Message.updateOne(
      { _id: message._id, deletedAt: null },
      { $set: { deletedAt: new Date(), body: '', image: null, reactions: [] } },
      { session }
    );
    await ChatImage.deleteOne({ message: message._id }, { session });
  });
  const deleted = await Message.findById(message._id).populate(REPLY_POPULATE);
  if (result.modifiedCount !== 1) return { message: toMessageView(deleted, userId) };

  const previewChanged = await Conversation.updateOne(
    {
      _id: conversation._id,
      'lastMessage.sender': message.sender,
      'lastMessage.createdAt': message.createdAt,
    },
    { $set: { 'lastMessage.body': '', 'lastMessage.image': false } }
  );

  const participantIds = conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-deleted', {
      conversationId: idOf(conversation),
      messageId: idOf(message),
    });
  }
  if (previewChanged.modifiedCount === 1) {
    await emitConversationToParticipants(conversation._id, participantIds);
  }
  return { message: toMessageView(deleted, userId) };
}

function folderFilter(userId, folder) {
  if (folder === 'requests') {
    return { participants: userId, status: 'pending', requestedBy: { $ne: userId } };
  }
  return {
    participants: userId,
    $or: [{ status: 'accepted' }, { status: { $in: ['pending', 'ignored'] }, requestedBy: userId }],
  };
}

async function paginate(Model, { filter, sort, query, populate }) {
  const { limit, cursor } = parsePaginationParams(query);
  const { sortSpec, cursorFilter, sortField } = buildCursorSortAndFilter({ sort, cursor });

  let finder = Model.find({ $and: [filter, cursorFilter] })
    .sort(sortSpec)
    .limit(limit + 1);
  if (populate) finder = finder.populate(populate);
  const docs = await finder;

  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor = hasMore ? encodeCursor({ value: last[sortField], id: last._id }) : null;
  return { items, pagination: { nextCursor, hasMore, limit } };
}

export async function listConversations({ userId, folder = 'chats', cursor, limit }) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const { items, pagination } = await paginate(Conversation, {
    filter: folderFilter(userObjectId, folder),
    sort: 'recent',
    query: { cursor, limit },
    populate: { path: 'participants', select: USER_FIELDS },
  });
  return { items: items.map((c) => toConversationView(c, userId)), pagination };
}

export async function getConversation({ userId, conversationId }) {
  return toConversationView(await loadConversationFor(userId, conversationId), userId);
}

export async function findConversationWith({ userId, username }) {
  const other = await User.findOne({ username: String(username).toLowerCase() }).select('_id');
  if (!other) throw conversationNotFound();
  const conversation = await Conversation.findOne({
    pairKey: Conversation.pairKeyFor(userId, other._id),
  }).populate('participants', USER_FIELDS);
  if (!conversation) throw conversationNotFound();
  const hiddenFromViewer =
    conversation.status === 'ignored' && idOf(conversation.requestedBy) !== String(userId);
  if (hiddenFromViewer) throw conversationNotFound();
  return toConversationView(conversation, userId);
}

export async function listMessages({ userId, conversationId, cursor, limit }) {
  const conversation = await loadConversationFor(userId, conversationId);
  const { items, pagination } = await paginate(Message, {
    filter: { conversation: conversation._id },
    sort: 'new',
    query: { cursor, limit },
    populate: REPLY_POPULATE,
  });
  const undelivered = items.filter((m) => idOf(m.sender) !== String(userId) && !m.deliveredAt);
  if (undelivered.length > 0) {
    const ids = undelivered.map((m) => m._id);
    await Message.updateMany(
      { _id: { $in: ids }, deliveredAt: null },
      { $set: { deliveredAt: new Date() } }
    );
    emitReceipts(undelivered[0].sender, conversation._id, ids, 'delivered');
  }
  return { items: items.map((m) => toMessageView(m, userId)), pagination };
}

export async function getMessageInfo({ userId, conversationId, messageId }) {
  const { message, own } = await loadMessageFor(userId, conversationId, messageId);
  if (!own) throw ApiError.forbidden('Only the sender can see message info');
  if (message.replyTo) await message.populate(REPLY_POPULATE);
  return {
    message: toMessageView(message, userId),
    info: {
      sentAt: message.createdAt,
      deliveredAt: message.deliveredAt || null,
      readAt: message.readAt || null,
      editedAt: message.editedAt || null,
    },
  };
}

export async function getMessageImage({ userId, conversationId, messageId }) {
  const { message } = await loadMessageFor(userId, conversationId, messageId);
  const image = message.image ? await ChatImage.findOne({ message: message._id }) : null;
  if (!image) throw ApiError.notFound('Image not found');
  return { mimeType: image.mimeType, data: image.data.toString('base64') };
}

async function answerRequest({ userId, conversationId, nextStatus }) {
  const conversation = await loadConversationFor(userId, conversationId);
  if (idOf(conversation.requestedBy) === String(userId)) {
    throw ApiError.forbidden('Only the recipient can answer a chat request');
  }

  if (nextStatus === 'accepted') await markMessagesSeen(conversation._id, userId);
  const update = { $set: { status: nextStatus } };
  if (nextStatus === 'accepted') update.$set[`unreadCounts.${userId}`] = 0;
  const result = await Conversation.updateOne({ _id: conversation._id, status: 'pending' }, update);
  if (result.modifiedCount !== 1) {
    throw ApiError.badRequest(
      nextStatus === 'accepted'
        ? 'This request cannot be accepted'
        : 'This request cannot be ignored'
    );
  }

  const notify = nextStatus === 'accepted' ? conversation.participants.map(idOf) : [String(userId)];
  await emitConversationToParticipants(conversation._id, notify);
  await emitUnread(userId);

  return getConversation({ userId, conversationId });
}

export function acceptRequest({ userId, conversationId }) {
  return answerRequest({ userId, conversationId, nextStatus: 'accepted' });
}

export function ignoreRequest({ userId, conversationId }) {
  return answerRequest({ userId, conversationId, nextStatus: 'ignored' });
}

export async function markRead({ userId, conversationId }) {
  const conversation = await loadConversationFor(userId, conversationId);
  await markMessagesSeen(conversation._id, userId);
  if (readUnread(conversation, userId) !== 0) {
    await Conversation.updateOne(
      { _id: conversation._id },
      { $set: { [`unreadCounts.${userId}`]: 0 } }
    );
    await emitConversationToParticipants(conversation._id, [userId]);
    await emitUnread(userId);
  }
  return getConversation({ userId, conversationId });
}
