import { Notification, Post, User } from '../models/index.js';
import { emitToUser } from '../realtime/socket.js';
import { ApiError } from '../utils/ApiError.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';

const DUPLICATE_KEY_ERROR = 11000;
const MAX_MENTIONS = 10;
const UPVOTE_MILESTONES = new Set([10, 50, 100, 500, 1000]);
const PREF_BY_TYPE = { reply: 'replies', mention: 'mentions', milestone: 'upvotes' };

const POPULATE = [
  { path: 'actor', select: 'username displayName avatarUrl' },
  { path: 'post', select: 'title community', populate: { path: 'community', select: 'name' } },
];

function formatNotification(doc) {
  const { actor, post } = doc;
  return {
    _id: String(doc._id),
    type: doc.type,
    target: doc.target,
    actor: actor
      ? {
          _id: String(actor._id),
          username: actor.username,
          displayName: actor.displayName || '',
          avatarUrl: actor.avatarUrl || '',
        }
      : null,
    post: post
      ? {
          _id: String(post._id),
          title: post.title,
          communityName: post.community?.name || '',
        }
      : null,
    commentId: doc.comment ? String(doc.comment) : null,
    milestone: doc.milestone ?? null,
    read: doc.read,
    createdAt: doc.createdAt,
  };
}

function countUnread(userId) {
  return Notification.countDocuments({ recipient: userId, read: false });
}

export function extractMentions(text = '') {
  const names = new Set();
  for (const match of text.matchAll(/(?<![\w/])\/?u\/([a-z0-9_]{3,30})(?!\w)/gi)) {
    names.add(match[1].toLowerCase());
    if (names.size === MAX_MENTIONS) break;
  }
  return [...names];
}

async function bestEffort(work) {
  try {
    await work();
  } catch (err) {
    console.error('[notifications]', err?.message || err);
  }
}

async function send(recipient, fields) {
  if (recipient.notificationPrefs?.[PREF_BY_TYPE[fields.type]] === false) return false;

  let created;
  try {
    created = await Notification.create({ ...fields, recipient: recipient._id });
  } catch (err) {
    if (err?.code === DUPLICATE_KEY_ERROR) return false;
    throw err;
  }
  await created.populate(POPULATE);
  emitToUser(String(recipient._id), 'notification:new', {
    notification: formatNotification(created),
    unreadCount: await countUnread(recipient._id),
  });
  return true;
}

async function sendMentions({ names, skipIds, fields }) {
  if (names.length === 0) return;
  const users = await User.find({ username: { $in: names }, _id: { $nin: skipIds } })
    .select('notificationPrefs')
    .lean();
  await Promise.all(users.map((user) => send(user, { ...fields, type: 'mention' })));
}

export function notifyCommentCreated({ comment, authorId, replyTo, target }) {
  return bestEffort(async () => {
    const fields = {
      actor: authorId,
      post: comment.post,
      comment: comment._id,
      dedupeKey: `comment:${comment._id}`,
    };
    const skipIds = [authorId];

    if (String(replyTo.author) !== String(authorId)) {
      const recipient = await User.findById(replyTo.author).select('notificationPrefs').lean();
      if (recipient && (await send(recipient, { ...fields, type: 'reply', target }))) {
        skipIds.push(recipient._id);
      }
    }
    await sendMentions({
      names: extractMentions(comment.content),
      skipIds,
      fields: { ...fields, target: 'comment' },
    });
  });
}

export function notifyMentions({ text, previous = '', authorId, postId, commentId = null }) {
  return bestEffort(() => {
    const before = new Set(extractMentions(previous));
    return sendMentions({
      names: extractMentions(text).filter((name) => !before.has(name)),
      skipIds: [authorId],
      fields: {
        actor: authorId,
        post: postId,
        comment: commentId,
        target: commentId ? 'comment' : 'post',
        dedupeKey: commentId ? `comment:${commentId}` : `post:${postId}`,
      },
    });
  });
}

export async function notifyPostMilestone({ postId, upvoteCount }) {
  if (!UPVOTE_MILESTONES.has(upvoteCount)) return;
  await bestEffort(async () => {
    const post = await Post.findById(postId).select('author').lean();
    const recipient = await User.findById(post?.author).select('notificationPrefs').lean();
    if (!recipient) return;
    await send(recipient, {
      type: 'milestone',
      target: 'post',
      post: postId,
      milestone: upvoteCount,
      dedupeKey: `milestone:${postId}:${upvoteCount}`,
    });
  });
}

export function withdrawNotifications({ postId, commentId }) {
  return bestEffort(async () => {
    const filter = commentId ? { comment: commentId } : { post: postId };
    const recipients = await Notification.distinct('recipient', filter);
    if (recipients.length === 0) return;
    await Notification.deleteMany(filter);
    recipients.forEach((id) => emitToUser(String(id), 'notification:refresh', {}));
  });
}

export async function listNotifications(userId, query) {
  const { limit, cursor } = parsePaginationParams(query);
  const { sortSpec, cursorFilter } = buildCursorSortAndFilter({ sort: 'new', cursor });

  const [docs, unreadCount] = await Promise.all([
    Notification.find({ recipient: userId, ...cursorFilter })
      .sort(sortSpec)
      .limit(limit + 1)
      .populate(POPULATE)
      .lean(),
    countUnread(userId),
  ]);
  const hasMore = docs.length > limit;
  const page = docs.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.filter((doc) => Boolean(doc.post)).map(formatNotification),
    unreadCount,
    pagination: {
      nextCursor: hasMore ? encodeCursor({ value: last.createdAt, id: last._id }) : null,
      hasMore,
      limit,
    },
  };
}

export async function markRead(userId, id = null) {
  if (id) {
    const result = await Notification.updateOne({ _id: id, recipient: userId }, { read: true });
    if (result.matchedCount === 0) throw ApiError.notFound('Notification not found');
  } else {
    await Notification.updateMany({ recipient: userId, read: false }, { read: true });
  }
  const unreadCount = await countUnread(userId);
  emitToUser(String(userId), 'notification:read', { id, unreadCount });
  return { unreadCount };
}
