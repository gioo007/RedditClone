import mongoose from 'mongoose';
import { ChatImage } from '../models/ChatImage.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { emitToUser } from '../realtime/socket.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeChatImage } from '../utils/chatImage.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';
import {
  CONVERSATION_POPULATE,
  USER_FIELDS,
  countedRecipients,
  isGroup,
  toUserView,
  loadViewableConversation,
  requestsFilter,
  idOf,
  conversationNotFound,
  readUnread,
  toConversationView,
  toMessageView,
  loadConversationFor,
  withTransaction,
  emitConversationToParticipants,
  emitUnread,
} from './chatShared.js';
import { acceptInvite, ignoreInvite } from './chatGroup.service.js';
import {
  markDeliveredIfOnline,
  markDeliveredToOnline,
  markLoaded,
  markMessagesSeen,
} from './chatReceipts.js';

const DUPLICATE_KEY_ERROR = 11000;
const REOPEN_RACE = 'CHAT_REOPEN_RACE';
const REPLY_POPULATE = { path: 'replyTo', select: '_id sender body image deletedAt' };

function messagePopulate(conversation) {
  return isGroup(conversation)
    ? [{ path: 'sender', select: USER_FIELDS }, REPLY_POPULATE]
    : REPLY_POPULATE;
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
              [`unreadCounts.${userId}`]: 0,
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

async function loadRecipientIds(conversationId, userId, session) {
  const group = await Conversation.findOne({ _id: conversationId, participants: userId })
    .select('participants')
    .session(session);
  if (!group) throw conversationNotFound();
  return group.participants.map(idOf).filter((id) => id !== String(userId));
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
    return { message: toMessageView(prior, userId, conversation), created: false };
  }

  const prior = await Message.findOne({ sender: userId, clientId });
  if (prior) return fromPrior(prior);
  if (conversation.status !== 'accepted') throw notAccepted();

  let replyTargetId = null;
  if (replyTo) {
    const target = mongoose.isValidObjectId(replyTo)
      ? await Message.findOne({ _id: replyTo, conversation: conversation._id }).select(
          '_id deletedAt'
        )
      : null;
    if (!target) throw ApiError.notFound('Reply target message not found');
    if (target.deletedAt) throw ApiError.badRequest('Cannot reply to a deleted message');
    replyTargetId = target._id;
  }

  const picture = image ? decodeChatImage(image.data) : null;
  const imageSize = image ? { width: image.width, height: image.height } : null;

  const group = isGroup(conversation);
  let otherIds = conversation.participants.map(idOf).filter((id) => id !== String(userId));
  let message;
  try {
    await withTransaction(async (session) => {
      if (group) otherIds = await loadRecipientIds(conversation._id, userId, session);
      const draft = {
        conversation: conversation._id,
        sender: userId,
        body,
        image: imageSize,
        replyTo: replyTargetId,
        clientId,
      };
      if (group) draft.recipients = otherIds.map((user) => ({ user }));
      [message] = await Message.create([draft], { session });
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
          $inc: Object.fromEntries(otherIds.map((id) => [`unreadCounts.${id}`, 1])),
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

  if (group) message = await markDeliveredToOnline(message, otherIds);
  else await markDeliveredIfOnline(message, otherIds[0]);
  if (message.replyTo) await message.populate(REPLY_POPULATE);

  const latest = group
    ? await Conversation.findById(conversation._id).populate(CONVERSATION_POPULATE)
    : null;
  const context = latest || conversation;
  for (const participantId of [String(userId), ...otherIds]) {
    emitToUser(participantId, 'chat:message', {
      conversationId: idOf(conversation),
      message: toMessageView(message, participantId, context),
    });
  }
  await emitConversationToParticipants(conversation._id, [userId, ...otherIds]);
  await Promise.all(otherIds.map(emitUnread));

  return { message: toMessageView(message, userId, context), created: true };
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
    return { message: toMessageView(message, userId, conversation) };
  }

  const result = await Message.updateOne(
    { _id: message._id, deletedAt: null },
    { $set: { body, editedAt: new Date() } }
  );
  if (result.modifiedCount !== 1) throw ApiError.badRequest('A deleted message cannot be edited');
  const edited = await Message.findById(message._id).populate(messagePopulate(conversation));
  if (!edited) throw ApiError.notFound('Message not found');

  const previewChanged = await Conversation.updateOne(
    {
      _id: conversation._id,
      'lastMessage.sender': message.sender,
      'lastMessage.createdAt': message.createdAt,
    },
    { $set: { 'lastMessage.body': body } }
  );

  const participantIds =
    !isGroup(conversation) && conversation.status === 'ignored'
      ? [idOf(conversation.requestedBy)]
      : conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-updated', {
      conversationId: idOf(conversation),
      message: toMessageView(edited, participantId, conversation),
    });
  }
  if (previewChanged.modifiedCount === 1) {
    await emitConversationToParticipants(conversation._id, participantIds);
  }
  return { message: toMessageView(edited, userId, conversation) };
}

export async function reactToMessage({ userId, conversationId, messageId, emoji }) {
  const { conversation, message } = await loadMessageFor(userId, conversationId, messageId);
  if (conversation.status !== 'accepted') throw notAccepted();
  if (message.deletedAt) throw ApiError.badRequest('Cannot react to a deleted message');

  const actorObjectId = new mongoose.Types.ObjectId(String(userId));
  const now = new Date();
  const populate = messagePopulate(conversation);

  const others = {
    $filter: {
      input: { $ifNull: ['$reactions', []] },
      as: 'r',
      cond: { $ne: ['$$r.user', actorObjectId] },
    },
  };

  const pipeline =
    emoji === null
      ? [{ $set: { reactions: others } }]
      : [
          {
            $set: {
              reactions: {
                $let: {
                  vars: {
                    current: { $ifNull: ['$reactions', []] },
                    existing: {
                      $filter: {
                        input: { $ifNull: ['$reactions', []] },
                        as: 'r',
                        cond: { $eq: ['$$r.user', actorObjectId] },
                      },
                    },
                  },
                  in: {
                    $cond: [
                      { $gt: [{ $size: '$$existing' }, 0] },
                      {
                        $cond: [
                          { $eq: [{ $arrayElemAt: ['$$existing.emoji', 0] }, emoji] },
                          {
                            $filter: {
                              input: '$$current',
                              as: 'r',
                              cond: { $ne: ['$$r.user', actorObjectId] },
                            },
                          },
                          {
                            $map: {
                              input: '$$current',
                              as: 'r',
                              in: {
                                $cond: [
                                  { $eq: ['$$r.user', actorObjectId] },
                                  { user: actorObjectId, emoji, createdAt: now },
                                  '$$r',
                                ],
                              },
                            },
                          },
                        ],
                      },
                      {
                        $concatArrays: [
                          '$$current',
                          [{ user: actorObjectId, emoji, createdAt: now }],
                        ],
                      },
                    ],
                  },
                },
              },
            },
          },
        ];

  const updated = await Message.findOneAndUpdate({ _id: message._id, deletedAt: null }, pipeline, {
    new: true,
    updatePipeline: true,
  }).populate(populate);

  if (!updated) throw ApiError.badRequest('Cannot react to a deleted message');

  const participantIds = conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-updated', {
      conversationId: idOf(conversation),
      message: toMessageView(updated, participantId, conversation),
    });
  }
  return { message: toMessageView(updated, userId, conversation) };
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
  const deleted = await Message.findById(message._id).populate(messagePopulate(conversation));
  if (!deleted) throw ApiError.notFound('Message not found');
  if (result.modifiedCount !== 1) return { message: toMessageView(deleted, userId, conversation) };

  const previewChanged = await Conversation.updateOne(
    {
      _id: conversation._id,
      'lastMessage.sender': message.sender,
      'lastMessage.createdAt': message.createdAt,
    },
    { $set: { 'lastMessage.body': '', 'lastMessage.image': false } }
  );

  const participantIds =
    !isGroup(conversation) && conversation.status === 'ignored'
      ? [idOf(conversation.requestedBy)]
      : conversation.participants.map(idOf);
  for (const participantId of participantIds) {
    emitToUser(participantId, 'chat:message-deleted', {
      conversationId: idOf(conversation),
      messageId: idOf(message),
    });
  }
  if (previewChanged.modifiedCount === 1) {
    await emitConversationToParticipants(conversation._id, participantIds);
  }
  return { message: toMessageView(deleted, userId, conversation) };
}

function chatsFilter(userId) {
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
  return toPage(await finder, limit, sortField);
}

function toPage(docs, limit, sortField) {
  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor = hasMore ? encodeCursor({ value: last[sortField], id: last._id }) : null;
  return { items, pagination: { nextCursor, hasMore, limit } };
}

async function listRequests(userId, query) {
  const { limit, cursor } = parsePaginationParams(query);
  const { sortSpec, cursorFilter, sortField } = buildCursorSortAndFilter({
    sort: 'recent',
    cursor,
  });
  const ownInvites = { $filter: { input: '$invites', cond: { $eq: ['$$this.user', userId] } } };
  const invitedAt = { $first: { $map: { input: ownInvites, in: '$$this.createdAt' } } };
  const rows = await Conversation.aggregate([
    { $match: requestsFilter(userId) },
    {
      $project: {
        [sortField]: { $cond: [{ $eq: ['$type', 'group'] }, invitedAt, `$${sortField}`] },
      },
    },
    { $match: cursorFilter },
    { $sort: sortSpec },
    { $limit: limit + 1 },
  ]);
  const page = toPage(rows, limit, sortField);
  const found = await Conversation.find({
    _id: { $in: page.items.map((row) => row._id) },
  }).populate(CONVERSATION_POPULATE);
  const byId = new Map(found.map((c) => [idOf(c), c]));
  return {
    items: page.items.map((row) => byId.get(idOf(row))).filter(Boolean),
    pagination: page.pagination,
  };
}

function listChats(userId, query) {
  return paginate(Conversation, {
    filter: chatsFilter(userId),
    sort: 'recent',
    query,
    populate: CONVERSATION_POPULATE,
  });
}

export async function listConversations({ userId, folder = 'chats', cursor, limit }) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const list = folder === 'requests' ? listRequests : listChats;
  const { items, pagination } = await list(userObjectId, { cursor, limit });
  return { items: items.map((c) => toConversationView(c, userId)), pagination };
}

export async function getConversation({ userId, conversationId }) {
  return toConversationView(await loadViewableConversation(userId, conversationId), userId);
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
    populate: messagePopulate(conversation),
  });
  await markLoaded(conversation, userId, items);
  return { items: items.map((m) => toMessageView(m, userId, conversation)), pagination };
}

export async function getMessageInfo({ userId, conversationId, messageId }) {
  const { conversation, message, own } = await loadMessageFor(userId, conversationId, messageId);
  if (!own) throw ApiError.forbidden('Only the sender can see message info');
  if (message.replyTo) await message.populate(REPLY_POPULATE);
  if (isGroup(conversation)) {
    const members = new Map(conversation.participants.map((p) => [idOf(p), toUserView(p)]));
    return {
      message: toMessageView(message, userId, conversation),
      info: {
        sentAt: message.createdAt,
        editedAt: message.editedAt || null,
        recipients: countedRecipients(message, conversation)
          .map((r) => ({
            user: members.get(idOf(r.user)),
            deliveredAt: r.deliveredAt,
            readAt: r.readAt,
          }))
          .filter((r) => Boolean(r.user)),
      },
    };
  }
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
  const conversation = await loadViewableConversation(userId, conversationId);
  if (isGroup(conversation)) {
    const answerInvite = nextStatus === 'accepted' ? acceptInvite : ignoreInvite;
    return answerInvite({ userId, conversation });
  }
  if (idOf(conversation.requestedBy) === String(userId)) {
    throw ApiError.forbidden('Only the recipient can answer a chat request');
  }

  const update = {
    $set: {
      status: nextStatus,
      [`unreadCounts.${userId}`]: 0,
    },
  };
  const result = await Conversation.updateOne({ _id: conversation._id, status: 'pending' }, update);
  if (result.modifiedCount !== 1) {
    throw ApiError.badRequest(
      nextStatus === 'accepted'
        ? 'This request cannot be accepted'
        : 'This request cannot be ignored'
    );
  }
  if (nextStatus === 'accepted') await markMessagesSeen(conversation, userId);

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
  await markMessagesSeen(conversation, userId);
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
