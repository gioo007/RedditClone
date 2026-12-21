import mongoose from 'mongoose';
import { ChatImage } from '../models/ChatImage.js';
import { Conversation, MAX_GROUP_SIZE } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { markMessagesSeen, recountWithout } from './chatReceipts.js';
import {
  CONVERSATION_POPULATE,
  USER_FIELDS,
  emitConversationToParticipants,
  emitRemoved,
  emitUnread,
  idOf,
  conversationNotFound,
  loadConversationFor,
  openInviteFilter,
  isGroup,
  toConversationView,
  withTransaction,
} from './chatShared.js';

const DUPLICATE_KEY_ERROR = 11000;
const MAX_ATTEMPTS = 3;

async function resolveUsernames(usernames) {
  const wanted = [...new Set(usernames.map((name) => name.toLowerCase()))];
  const users = await User.find({ username: { $in: wanted } }).select(USER_FIELDS);
  const found = new Set(users.map((user) => user.username));
  const missing = wanted.filter((name) => !found.has(name));
  if (missing.length > 0) throw ApiError.notFound(`User not found: ${missing.join(', ')}`);
  return users;
}

function rejectSelf(users, userId) {
  if (users.some((user) => idOf(user) === String(userId))) {
    throw ApiError.badRequest('You cannot invite yourself');
  }
}

async function viewFor(userId, conversationId) {
  return toConversationView(await loadConversationFor(userId, conversationId), userId);
}

export async function createGroup({ userId, name, usernames, clientId }) {
  const pairKey = `group:${userId}:${clientId}`;

  async function findExisting() {
    const existing = await Conversation.findOne({ pairKey, participants: userId }).populate(
      CONVERSATION_POPULATE
    );
    return existing && { conversation: toConversationView(existing, userId), created: false };
  }

  const existing = await findExisting();
  if (existing) return existing;

  const invited = await resolveUsernames(usernames);
  rejectSelf(invited, userId);

  let group;
  try {
    group = await Conversation.create({
      type: 'group',
      name,
      owner: userId,
      requestedBy: userId,
      participants: [userId],
      invites: invited.map((user) => ({ user: user._id })),
      pairKey,
      status: 'accepted',
    });
  } catch (err) {
    const again = err?.code === DUPLICATE_KEY_ERROR ? await findExisting() : null;
    if (again) return again;
    throw err;
  }

  const invitedIds = invited.map(idOf);
  await emitConversationToParticipants(group._id, [userId, ...invitedIds]);
  await Promise.all(invitedIds.map(emitUnread));
  return { conversation: await viewFor(userId, group._id), created: true };
}

function rejectMember(conversation, userId) {
  if (conversation.participants.some((p) => idOf(p) === String(userId))) {
    throw ApiError.badRequest('You are already in this group');
  }
}

export async function acceptInvite({ userId, conversation }) {
  rejectMember(conversation, userId);
  const updated = await Conversation.findOneAndUpdate(
    { _id: conversation._id, participants: { $ne: userId }, ...openInviteFilter(userId) },
    {
      $pull: { invites: { user: userId } },
      $push: { participants: userId },
      $set: { [`unreadCounts.${userId}`]: 0 },
    },
    { new: true }
  );
  if (!updated) throw conversationNotFound();

  await markMessagesSeen(await loadConversationFor(userId, updated._id), userId);
  await emitConversationToParticipants(updated._id, updated.participants);
  await emitUnread(userId);
  return viewFor(userId, updated._id);
}

export async function ignoreInvite({ userId, conversation }) {
  rejectMember(conversation, userId);
  const result = await Conversation.updateOne(
    { _id: conversation._id, participants: { $ne: userId }, ...openInviteFilter(userId) },
    { $addToSet: { ignoredBy: userId } }
  );
  if (result.modifiedCount !== 1) throw conversationNotFound();

  emitRemoved(userId, conversation._id);
  await emitUnread(userId);
  return toConversationView(conversation, userId);
}

async function loadGroupFor(userId, conversationId) {
  const group = await loadConversationFor(userId, conversationId);
  if (!isGroup(group)) throw conversationNotFound();
  return group;
}

async function loadOwnedGroup(userId, conversationId) {
  const group = await loadGroupFor(userId, conversationId);
  if (idOf(group.owner) !== String(userId)) {
    throw ApiError.forbidden('Only the group owner can do this');
  }
  return group;
}

function membersOf(group) {
  return group.participants.map(idOf);
}

function invitedTo(group) {
  return group.invites.map((invite) => idOf(invite.user));
}

export async function renameGroup({ userId, conversationId, name }) {
  const group = await loadOwnedGroup(userId, conversationId);
  const result = await Conversation.updateOne(
    { _id: group._id, owner: userId },
    { $set: { name } }
  );
  if (result.matchedCount !== 1) throw conversationNotFound();
  await emitConversationToParticipants(group._id, [...membersOf(group), ...invitedTo(group)]);
  return viewFor(userId, group._id);
}

export async function inviteToGroup({ userId, conversationId, usernames }) {
  await loadOwnedGroup(userId, conversationId);
  const users = await resolveUsernames(usernames);
  rejectSelf(users, userId);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const group = await loadOwnedGroup(userId, conversationId);
    const present = new Set([...membersOf(group), ...invitedTo(group)]);
    const newIds = users.map((user) => user._id).filter((id) => !present.has(String(id)));
    if (newIds.length === 0) return toConversationView(group, userId);
    if (present.size + newIds.length > MAX_GROUP_SIZE) break;

    const result = await Conversation.updateOne(
      {
        _id: group._id,
        owner: userId,
        participants: { $nin: newIds },
        'invites.user': { $nin: newIds },
        $expr: {
          $lte: [
            { $add: [{ $size: '$participants' }, { $size: '$invites' }, newIds.length] },
            MAX_GROUP_SIZE,
          ],
        },
      },
      { $push: { invites: { $each: newIds.map((user) => ({ user })) } } }
    );
    if (result.modifiedCount === 1) {
      await emitConversationToParticipants(group._id, [...membersOf(group), ...newIds]);
      await Promise.all(newIds.map((id) => emitUnread(id)));
      return viewFor(userId, group._id);
    }
  }
  throw ApiError.badRequest(`This group is full (${MAX_GROUP_SIZE} people at most)`);
}

export async function removeFromGroup({ userId, conversationId, targetId }) {
  const group = await loadOwnedGroup(userId, conversationId);
  if (String(targetId) === String(userId)) {
    throw ApiError.badRequest('You cannot remove yourself. Leave the group instead');
  }
  const updated = await Conversation.findOneAndUpdate(
    {
      _id: group._id,
      owner: userId,
      $or: [{ participants: targetId }, { 'invites.user': targetId }],
    },
    {
      $pull: { participants: targetId, invites: { user: targetId } },
      $unset: { [`unreadCounts.${targetId}`]: '' },
    },
    { new: true }
  );
  if (!updated) throw ApiError.notFound('This person is not in the group');

  emitRemoved(targetId, group._id);
  await emitUnread(targetId);
  await emitConversationToParticipants(group._id, updated.participants);
  await recountWithout(targetId, updated);
  return viewFor(userId, group._id);
}

async function stepOut(groupId, userId) {
  const leaver = new mongoose.Types.ObjectId(String(userId));
  return Conversation.findOneAndUpdate(
    { _id: groupId, participants: leaver, 'participants.1': { $exists: true } },
    [
      {
        $set: {
          participants: {
            $filter: { input: '$participants', cond: { $ne: ['$$this', leaver] } },
          },
        },
      },
      {
        $set: {
          owner: {
            $cond: [{ $eq: ['$owner', leaver] }, { $arrayElemAt: ['$participants', 0] }, '$owner'],
          },
        },
      },
      { $unset: `unreadCounts.${leaver}` },
    ],
    { new: true }
  );
}

async function deleteIfAlone(groupId, userId) {
  let deleted = null;
  await withTransaction(async (session) => {
    deleted = await Conversation.findOneAndDelete(
      { _id: groupId, participants: [userId] },
      { session }
    );
    if (!deleted) return;
    const messageIds = await Message.find({ conversation: groupId })
      .distinct('_id')
      .session(session);
    await ChatImage.deleteMany({ message: { $in: messageIds } }, { session });
    await Message.deleteMany({ conversation: groupId }, { session });
  });
  return deleted;
}

export async function leaveGroup({ userId, conversationId }) {
  const group = await loadGroupFor(userId, conversationId);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const remaining = await stepOut(group._id, userId);
    if (remaining) {
      emitRemoved(userId, group._id);
      await emitUnread(userId);
      await emitConversationToParticipants(group._id, remaining.participants);
      await recountWithout(userId, remaining);
      return { left: true };
    }
    const deleted = await deleteIfAlone(group._id, userId);
    if (deleted) {
      const affected = [String(userId), ...invitedTo(deleted)];
      affected.forEach((id) => emitRemoved(id, group._id));
      await Promise.all(affected.map((id) => emitUnread(id)));
      return { left: true };
    }
  }
  throw conversationNotFound();
}
