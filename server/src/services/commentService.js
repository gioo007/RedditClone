import { Comment, Community, MAX_COMMENT_DEPTH, Post } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  notifyCommentCreated,
  notifyMentions,
  withdrawNotifications,
} from './notification.service.js';
import { castCommentVote, getUserVotesMap } from './vote.service.js';

const AUTHOR_SELECT = 'username displayName avatarUrl';
const DELETED_AUTHOR = {
  _id: '000000000000000000000000',
  username: '[deleted]',
  displayName: '[deleted]',
  avatarUrl: '',
};

/**
 * Format a comment document into the API response shape defined in `docs/openapi.yaml`,
 * masking content/author when soft-deleted or removed while preserving thread structure.
 */
export function formatComment(doc, userVote = 0) {
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const isDeleted = Boolean(plain.isDeleted);
  const isRemoved = Boolean(plain.isRemoved);

  let content = plain.content;
  let author = plain.author;

  if (isDeleted) {
    content = '[deleted]';
    author = { ...DELETED_AUTHOR };
  } else if (isRemoved) {
    content = '[removed by moderator]';
  }

  return {
    _id: String(plain._id),
    post: String(plain.post?._id || plain.post),
    community: String(plain.community?._id || plain.community),
    author:
      author && typeof author === 'object'
        ? {
            _id: String(author._id),
            username: author.username || '[deleted]',
            displayName: author.displayName || '',
            avatarUrl: author.avatarUrl || '',
          }
        : { ...DELETED_AUTHOR },
    parentComment: plain.parentComment
      ? String(plain.parentComment?._id || plain.parentComment)
      : null,
    depth: plain.depth ?? 0,
    content,
    score: plain.score ?? 0,
    upvoteCount: plain.upvoteCount ?? 0,
    downvoteCount: plain.downvoteCount ?? 0,
    userVote,
    isDeleted,
    isRemoved,
    removedReason: plain.removedReason ?? null,
    editedAt: plain.editedAt ?? null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function isCommunityModerator(community, userId) {
  const uid = String(userId);
  if (String(community.creator?._id || community.creator) === uid) {
    return true;
  }
  return Array.isArray(community.moderators)
    ? community.moderators.some((mod) => String(mod?._id || mod) === uid)
    : false;
}

export async function listCommentsByPost({ postId, sort = 'top', userId = null }) {
  const post = await Post.findById(postId).select('_id').lean();
  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  const sortSpec = sort === 'new' ? { createdAt: -1, _id: -1 } : { score: -1, _id: -1 };

  const comments = await Comment.find({ post: postId })
    .sort(sortSpec)
    .populate('author', AUTHOR_SELECT)
    .lean();

  const votesMap = await getUserVotesMap({
    userId,
    targetType: 'Comment',
    targetIds: comments.map((c) => c._id),
  });

  return comments.map((comment) => formatComment(comment, votesMap.get(String(comment._id)) || 0));
}

export async function createComment({ postId, userId, content, parentCommentId = null }) {
  const post = await Post.findById(postId)
    .select('_id author community isDeleted isRemoved')
    .lean();
  if (!post) {
    throw ApiError.notFound('Post not found');
  }
  if (post.isDeleted || post.isRemoved) {
    throw ApiError.badRequest('Cannot comment on a deleted or removed post');
  }

  let depth = 0;
  let parentRef = null;
  let replyTo = post;

  if (parentCommentId) {
    const parent = await Comment.findById(parentCommentId)
      .select('_id author post depth isDeleted isRemoved')
      .lean();
    if (!parent) {
      throw ApiError.notFound('Parent comment not found');
    }
    if (String(parent.post) !== String(postId)) {
      throw ApiError.badRequest('Parent comment does not belong to this post');
    }
    if (parent.isDeleted || parent.isRemoved) {
      throw ApiError.badRequest('Cannot reply to a deleted or removed comment');
    }
    if (parent.depth >= MAX_COMMENT_DEPTH) {
      throw ApiError.badRequest(`Comment nesting depth cannot exceed ${MAX_COMMENT_DEPTH}`);
    }
    depth = parent.depth + 1;
    parentRef = parent._id;
    replyTo = parent;
  }

  const created = await Comment.create({
    post: post._id,
    community: post.community,
    author: userId,
    parentComment: parentRef,
    depth,
    content,
  });

  await Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });
  await notifyCommentCreated({
    comment: created,
    authorId: userId,
    replyTo,
    target: parentRef ? 'comment' : 'post',
  });
  await created.populate('author', AUTHOR_SELECT);

  return formatComment(created, 0);
}

export async function updateComment({ commentId, userId, content }) {
  const comment = await Comment.findById(commentId).populate('author', AUTHOR_SELECT);
  if (!comment) {
    throw ApiError.notFound('Comment not found');
  }
  if (String(comment.author?._id || comment.author) !== String(userId)) {
    throw ApiError.forbidden('You can only edit your own comments');
  }
  if (comment.isDeleted || comment.isRemoved) {
    throw ApiError.badRequest('Cannot edit a deleted or removed comment');
  }

  const previous = comment.content;
  comment.content = content;
  comment.editedAt = new Date();
  await comment.save();
  await notifyMentions({
    text: content,
    previous,
    authorId: userId,
    postId: comment.post,
    commentId: comment._id,
  });

  const votesMap = await getUserVotesMap({
    userId,
    targetType: 'Comment',
    targetIds: [comment._id],
  });

  return formatComment(comment, votesMap.get(String(comment._id)) || 0);
}

export async function deleteOwnComment({ commentId, userId }) {
  const existing = await Comment.findById(commentId).select('author').lean();
  if (!existing) {
    throw ApiError.notFound('Comment not found');
  }
  if (String(existing.author) !== String(userId)) {
    throw ApiError.forbidden('You can only delete your own comments');
  }

  const previous = await Comment.findOneAndUpdate(
    { _id: commentId, isDeleted: false },
    { $set: { isDeleted: true } },
    { new: false }
  ).select('post isRemoved');

  if (previous) {
    await withdrawNotifications({ commentId: previous._id });
    if (!previous.isRemoved) {
      await Post.updateOne(
        { _id: previous.post, commentCount: { $gt: 0 } },
        { $inc: { commentCount: -1 } }
      );
    }
  }

  const comment = await Comment.findById(commentId).populate('author', AUTHOR_SELECT);
  return formatComment(comment, 0);
}

export async function removeCommentAsModerator({ commentId, userId, reason = null }) {
  const existing = await Comment.findById(commentId).select('community').lean();
  if (!existing) {
    throw ApiError.notFound('Comment not found');
  }

  const community = await Community.findById(existing.community)
    .select('creator moderators')
    .lean();
  if (!community) {
    throw ApiError.notFound('Community not found');
  }
  if (!isCommunityModerator(community, userId)) {
    throw ApiError.forbidden('Only community moderators can remove comments');
  }

  const previous = await Comment.findOneAndUpdate(
    { _id: commentId, isRemoved: false },
    { $set: { isRemoved: true, removedBy: userId, removedReason: reason || null } },
    { new: false }
  ).select('post isDeleted');

  let comment;
  if (previous) {
    await withdrawNotifications({ commentId: previous._id });
    if (!previous.isDeleted) {
      await Post.updateOne(
        { _id: previous.post, commentCount: { $gt: 0 } },
        { $inc: { commentCount: -1 } }
      );
    }
    comment = await Comment.findById(commentId).populate('author', AUTHOR_SELECT);
  } else {
    comment = await Comment.findByIdAndUpdate(
      commentId,
      { $set: { removedBy: userId, removedReason: reason || null } },
      { new: true }
    ).populate('author', AUTHOR_SELECT);
  }

  return formatComment(comment, 0);
}

export async function voteOnComment({ commentId, userId, value }) {
  const comment = await Comment.findById(commentId).select('_id isDeleted isRemoved').lean();
  if (!comment) {
    throw ApiError.notFound('Comment not found');
  }
  if (comment.isDeleted || comment.isRemoved) {
    throw ApiError.badRequest('Cannot vote on a deleted or removed comment');
  }

  return castCommentVote(userId, commentId, value);
}
