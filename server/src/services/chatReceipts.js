import { Message } from '../models/Message.js';
import { emitToUser, isUserOnline } from '../realtime/socket.js';
import { groupReceipt, idOf, isGroup } from './chatShared.js';

function emitReceipts(senderId, conversationId, receipts) {
  if (receipts.length === 0) return;
  emitToUser(String(senderId), 'chat:receipts', {
    conversationId: String(conversationId),
    receipts,
  });
}

function sameReceipt(messageIds, receipt) {
  return messageIds.map((id) => ({ messageId: String(id), receipt }));
}

const MAX_RECOUNTED_MESSAGES = 200;

function emitGroupReceipts(conversation, messages) {
  for (const memberId of conversation.participants.map(idOf)) {
    const own = messages.filter((m) => idOf(m.sender) === memberId);
    emitReceipts(
      memberId,
      conversation._id,
      own.map((m) => ({ messageId: idOf(m), ...groupReceipt(m, conversation) }))
    );
  }
}

export async function recountWithout(userId, conversation) {
  const messages = await Message.find({
    conversation: conversation._id,
    'recipients.user': userId,
    'recipients.readAt': null,
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(MAX_RECOUNTED_MESSAGES)
    .select('sender recipients');
  emitGroupReceipts(conversation, messages);
}

async function markGroupMessages(conversation, userId, { seen, messageIds }) {
  const now = new Date();
  const pendingField = seen ? 'readAt' : 'deliveredAt';
  const filter = {
    conversation: conversation._id,
    recipients: { $elemMatch: { user: userId, [pendingField]: null } },
  };
  if (messageIds) filter._id = { $in: messageIds };
  const ids = (await Message.find(filter).select('_id').lean()).map((m) => m._id);
  if (ids.length === 0) return;

  const set = { 'recipients.$[undelivered].deliveredAt': now };
  const arrayFilters = [{ 'undelivered.user': userId, 'undelivered.deliveredAt': null }];
  if (seen) {
    set['recipients.$[unread].readAt'] = now;
    arrayFilters.push({ 'unread.user': userId, 'unread.readAt': null });
  }
  await Message.updateMany({ _id: { $in: ids } }, { $set: set }, { arrayFilters });

  const updated = await Message.find({ _id: { $in: ids } }).select('sender recipients');
  emitGroupReceipts(conversation, updated);
}

export async function markDeliveredIfOnline(message, recipientId) {
  if (!(await isUserOnline(recipientId))) return;
  const at = new Date();
  await Message.updateOne({ _id: message._id, deliveredAt: null }, { $set: { deliveredAt: at } });
  message.deliveredAt = at;
}

export async function markDeliveredToOnline(message, recipientIds) {
  const online = await Promise.all(recipientIds.map(isUserOnline));
  const onlineIds = recipientIds.filter((_, index) => online[index]);
  if (onlineIds.length === 0) return message;
  const updated = await Message.findOneAndUpdate(
    { _id: message._id },
    { $set: { 'recipients.$[online].deliveredAt': new Date() } },
    {
      arrayFilters: [{ 'online.user': { $in: onlineIds }, 'online.deliveredAt': null }],
      new: true,
    }
  );
  return updated || message;
}

export async function markLoaded(conversation, userId, messages) {
  if (isGroup(conversation)) {
    await markGroupMessages(conversation, userId, { messageIds: messages.map((m) => m._id) });
    return;
  }
  const undelivered = messages.filter((m) => idOf(m.sender) !== String(userId) && !m.deliveredAt);
  if (undelivered.length === 0) return;
  const ids = undelivered.map((m) => m._id);
  await Message.updateMany(
    { _id: { $in: ids }, deliveredAt: null },
    { $set: { deliveredAt: new Date() } }
  );
  emitReceipts(undelivered[0].sender, conversation._id, sameReceipt(ids, 'delivered'));
}

export async function markMessagesSeen(conversation, userId) {
  if (isGroup(conversation)) {
    await markGroupMessages(conversation, userId, { seen: true });
    return;
  }
  const unseen = await Message.find({
    conversation: conversation._id,
    sender: { $ne: userId },
    readAt: null,
  }).select('_id sender');
  if (unseen.length === 0) return;
  const now = new Date();
  const ids = unseen.map((m) => m._id);
  await Message.updateMany({ _id: { $in: ids }, readAt: null }, [
    { $set: { readAt: now, deliveredAt: { $ifNull: ['$deliveredAt', now] } } },
  ]);
  emitReceipts(unseen[0].sender, conversation._id, sameReceipt(ids, 'seen'));
}
