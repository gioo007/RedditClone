import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { emitToUser } from '../realtime/socket.js';
import { ApiError } from '../utils/ApiError.js';

export const USER_FIELDS = '_id username displayName avatarUrl';
export const CONVERSATION_POPULATE = [
  { path: 'participants', select: USER_FIELDS },
  { path: 'owner', select: USER_FIELDS },
  { path: 'invites.user', select: USER_FIELDS },
  { path: 'lastMessage.sender', select: USER_FIELDS },
];

export function isGroup(conversation) {
  return conversation.type === 'group';
}

export function idOf(value) {
  return String(value?._id || value);
}

export function conversationNotFound() {
  return ApiError.notFound('Conversation not found');
}

export function readUnread(conversation, userId) {
  const counts = conversation.unreadCounts;
  if (!counts) return 0;
  if (counts instanceof Map) return counts.get(String(userId)) || 0;
  return counts[String(userId)] || 0;
}

export function toUserView(user) {
  if (!user || !user.username) return null;
  return {
    _id: idOf(user),
    username: user.username,
    displayName: user.displayName || '',
    avatarUrl: user.avatarUrl || '',
  };
}

function toLastMessageView(last) {
  if (!last?.createdAt) return null;
  return {
    body: last.body,
    sender: idOf(last.sender),
    createdAt: last.createdAt,
    image: Boolean(last.image),
    deleted: !last.body && !last.image,
  };
}

function toGroupView(conversation, viewer) {
  const members = conversation.participants;
  const isMember = members.some((p) => idOf(p) === viewer);
  const last = conversation.lastMessage;
  const view = {
    _id: idOf(conversation),
    type: 'group',
    status: isMember ? 'accepted' : 'pending',
    isRequester: false,
    otherUser: null,
    name: conversation.name,
    owner: toUserView(conversation.owner),
    memberCount: members.length,
    lastMessage: null,
    lastMessageAt: conversation.lastMessageAt,
    unreadCount: 0,
    createdAt: conversation.createdAt,
  };
  if (!isMember) {
    const invite = conversation.invites.find((i) => idOf(i.user) === viewer);
    if (invite) view.lastMessageAt = invite.createdAt;
    return view;
  }

  view.members = members.map(toUserView).filter(Boolean);
  view.unreadCount = readUnread(conversation, viewer);
  const lastMessage = toLastMessageView(last);
  if (lastMessage) {
    view.lastMessage = { ...lastMessage, senderUsername: last.sender?.username || '' };
  }
  if (idOf(conversation.owner) === viewer) {
    view.invited = conversation.invites.map((invite) => toUserView(invite.user)).filter(Boolean);
  }
  return view;
}

export function toConversationView(conversation, viewerId) {
  const viewer = String(viewerId);
  if (isGroup(conversation)) return toGroupView(conversation, viewer);
  const other = conversation.participants.find((p) => idOf(p) !== viewer);
  const isRequester = idOf(conversation.requestedBy) === viewer;
  const status = conversation.status === 'ignored' && isRequester ? 'pending' : conversation.status;

  return {
    _id: idOf(conversation),
    type: 'direct',
    status,
    isRequester,
    otherUser: toUserView(other),
    lastMessage: toLastMessageView(conversation.lastMessage),
    lastMessageAt: conversation.lastMessageAt,
    unreadCount: readUnread(conversation, viewer),
    createdAt: conversation.createdAt,
  };
}

export function receiptOf(message) {
  if (message.readAt) return 'seen';
  if (message.deliveredAt) return 'delivered';
  return 'sent';
}

export function countedRecipients(message, conversation) {
  const members = new Set(conversation.participants.map(idOf));
  return (message.recipients || []).filter((r) => members.has(idOf(r.user)));
}

export function groupReceipt(message, conversation) {
  const counted = countedRecipients(message, conversation);
  const everyone = (field) => counted.length > 0 && counted.every((r) => r[field]);
  let receipt = 'sent';
  if (everyone('readAt')) receipt = 'seen';
  else if (everyone('deliveredAt')) receipt = 'delivered';
  return {
    receipt,
    seenCount: counted.filter((r) => r.readAt).length,
    recipientCount: counted.length,
  };
}

function senderUserOf(message, conversation) {
  if (message.sender?.username) return toUserView(message.sender);
  const sender = idOf(message.sender);
  return toUserView(conversation.participants.find((p) => idOf(p) === sender));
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

export function toMessageView(message, viewerId = null, conversation = null) {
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
  const own = Boolean(viewerId) && idOf(message.sender) === String(viewerId);
  if (conversation && isGroup(conversation)) {
    view.senderUser = senderUserOf(message, conversation);
    if (own) Object.assign(view, groupReceipt(message, conversation));
  } else if (own) {
    view.receipt = receiptOf(message);
  }
  return view;
}

async function findOneOr404(conversationId, access) {
  if (!mongoose.isValidObjectId(conversationId)) throw conversationNotFound();
  const conversation = await Conversation.findOne({ _id: conversationId, ...access }).populate(
    CONVERSATION_POPULATE
  );
  if (!conversation) throw conversationNotFound();
  return conversation;
}

export function loadConversationFor(userId, conversationId) {
  return findOneOr404(conversationId, { participants: userId });
}

export function openInviteFilter(userId) {
  return { type: 'group', 'invites.user': userId, ignoredBy: { $ne: userId } };
}

export function requestsFilter(userId) {
  return {
    $or: [
      { participants: userId, status: 'pending', requestedBy: { $ne: userId } },
      openInviteFilter(userId),
    ],
  };
}

export function loadViewableConversation(userId, conversationId) {
  return findOneOr404(conversationId, {
    $or: [{ participants: userId }, openInviteFilter(userId)],
  });
}

export async function withTransaction(work) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

function canView(conversation, userId) {
  const holds = (ids) => ids.some((id) => idOf(id) === String(userId));
  if (holds(conversation.participants)) return true;
  return holds(conversation.invites.map((i) => i.user)) && !holds(conversation.ignoredBy);
}

export async function emitConversationToParticipants(conversationId, userIds) {
  const conversation = await Conversation.findById(conversationId).populate(CONVERSATION_POPULATE);
  if (!conversation) return;
  for (const userId of userIds) {
    if (!canView(conversation, userId)) continue;
    emitToUser(String(userId), 'chat:conversation', {
      conversation: toConversationView(conversation, userId),
    });
  }
}

export function emitRemoved(userId, conversationId) {
  emitToUser(String(userId), 'chat:conversation-removed', {
    conversationId: String(conversationId),
  });
}

export async function getUnreadSummary(userId) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const [accepted, requests] = await Promise.all([
    Conversation.find({ participants: userObjectId, status: 'accepted' })
      .select('unreadCounts')
      .lean(),
    Conversation.countDocuments({
      ...requestsFilter(userObjectId),
    }),
  ]);
  const chats = accepted.reduce((sum, c) => sum + readUnread(c, userId), 0);
  return { chats, requests };
}

export async function emitUnread(userId) {
  emitToUser(String(userId), 'chat:unread', await getUnreadSummary(userId));
}
