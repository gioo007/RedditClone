import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Community, Post } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';
import { generatePostSummary } from './ai.service.js';
import { deleteImageAt, deletePostImages, readImageAt, storeImage } from './image.service.js';
import { notifyMentions, withdrawNotifications } from './notification.service.js';
import { getUserVotesMap } from './vote.service.js';

export const AUTHOR_SELECT = '_id username displayName avatarUrl';
export const COMMUNITY_SELECT = '_id name title iconUrl';

export function formatPostDto(postDoc, userVote = 0) {
  const raw = typeof postDoc.toObject === 'function' ? postDoc.toObject() : postDoc;

  const isRemoved = Boolean(raw.isRemoved);
  const isDeleted = Boolean(raw.isDeleted);

  let content = raw.content ?? '';
  let linkUrl = raw.linkUrl ?? '';
  let imageUrl = raw.imageUrl ?? '';

  if (isRemoved) {
    content = '[removed by moderator]';
    linkUrl = '';
    imageUrl = '';
  } else if (isDeleted) {
    content = '[deleted]';
    linkUrl = '';
    imageUrl = '';
  }

  const author =
    raw.author && typeof raw.author === 'object' && '_id' in raw.author
      ? {
          _id: String(raw.author._id),
          username: raw.author.username,
          displayName: raw.author.displayName ?? '',
          avatarUrl: raw.author.avatarUrl ?? '',
        }
      : {
          _id: String(raw.author),
          username: '[unknown]',
          displayName: '',
          avatarUrl: '',
        };

  const community =
    raw.community && typeof raw.community === 'object' && '_id' in raw.community
      ? {
          _id: String(raw.community._id),
          name: raw.community.name,
          title: raw.community.title || raw.community.name,
          iconUrl: raw.community.iconUrl ?? '',
        }
      : {
          _id: String(raw.community),
          name: '',
          title: '',
          iconUrl: '',
        };

  return {
    _id: String(raw._id),
    title: raw.title,
    type: raw.type,
    content,
    linkUrl,
    imageUrl,
    author,
    community,
    score: raw.score ?? 0,
    upvoteCount: raw.upvoteCount ?? 0,
    downvoteCount: raw.downvoteCount ?? 0,
    commentCount: raw.commentCount ?? 0,
    userVote,
    aiSummary: isDeleted || isRemoved ? null : (raw.aiSummary ?? null),
    isDeleted,
    isRemoved,
    removedReason: raw.removedReason ?? null,
    editedAt: raw.editedAt ?? null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

async function getViewerVote(viewerId, postId) {
  if (!viewerId) return 0;
  const votesMap = await getUserVotesMap({
    userId: viewerId,
    targetType: 'Post',
    targetIds: [postId],
  });
  return votesMap.get(String(postId)) || 0;
}

export async function listPaginatedPosts({
  filter = {},
  sort = 'new',
  cursor = null,
  limit = 20,
  viewerId = null,
} = {}) {
  const { limit: parsedLimit, cursor: decodedCursor } = parsePaginationParams({ cursor, limit });
  const { sortSpec, cursorFilter, sortField } = buildCursorSortAndFilter({
    sort,
    cursor: decodedCursor,
  });

  const docs = await Post.find({
    ...filter,
    isDeleted: false,
    isRemoved: false,
    ...cursorFilter,
  })
    .sort(sortSpec)
    .limit(parsedLimit + 1)
    .populate('author', AUTHOR_SELECT)
    .populate('community', COMMUNITY_SELECT)
    .lean();

  const hasMore = docs.length > parsedLimit;
  const items = docs.slice(0, parsedLimit);

  const votesMap =
    viewerId && items.length > 0
      ? await getUserVotesMap({
          userId: viewerId,
          targetType: 'Post',
          targetIds: items.map((doc) => doc._id),
        })
      : new Map();

  const data = items.map((doc) => formatPostDto(doc, votesMap.get(String(doc._id)) ?? 0));

  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor({ value: last[sortField], id: last._id }) : null;

  return {
    data,
    pagination: {
      nextCursor,
      hasMore,
      limit: parsedLimit,
    },
  };
}

export async function createPost({
  communityName,
  authorId,
  title,
  type = 'text',
  content = '',
  linkUrl = '',
  image = null,
}) {
  const community = await Community.findOne({ nameLower: communityName.toLowerCase() });
  if (!community) {
    throw ApiError.notFound(`Community r/${communityName} not found`);
  }

  const postId = new mongoose.Types.ObjectId();
  const imageUrl =
    type === 'image' && image
      ? await storeImage({ owner: authorId, post: postId, data: image.data })
      : '';

  let post;
  try {
    post = await Post.create({
      _id: postId,
      title,
      type,
      content,
      linkUrl: type === 'link' ? linkUrl : '',
      imageUrl,
      author: authorId,
      community: community._id,
    });
  } catch (err) {
    await deleteImageAt(imageUrl, authorId);
    throw err;
  }

  await Community.updateOne({ _id: community._id }, { $inc: { postCount: 1 } });
  await notifyMentions({ text: content, authorId, postId: post._id });

  await post.populate([
    { path: 'author', select: AUTHOR_SELECT },
    { path: 'community', select: COMMUNITY_SELECT },
  ]);

  return formatPostDto(post, 0);
}

export async function getPostById({ postId, viewerId = null }) {
  const post = await Post.findById(postId)
    .populate('author', AUTHOR_SELECT)
    .populate('community', COMMUNITY_SELECT);

  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  const userVote = await getViewerVote(viewerId, post._id);
  return formatPostDto(post, userVote);
}

export async function updatePost({ postId, userId, updates = {} }) {
  const post = await Post.findById(postId);
  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  if (String(post.author) !== String(userId)) {
    throw ApiError.forbidden('Only the post author can edit this post');
  }

  if (post.isDeleted || post.isRemoved) {
    throw ApiError.badRequest('Cannot edit a deleted or removed post');
  }

  const previousContent = post.content;
  let bodyChanged = false;

  if (updates.content !== undefined && updates.content !== post.content) {
    post.content = updates.content;
    bodyChanged = true;
  }

  if (updates.linkUrl !== undefined) {
    if (post.type !== 'link') {
      throw ApiError.badRequest('linkUrl can only be updated on link posts', [
        { field: 'linkUrl', message: 'Post type is not link' },
      ]);
    }
    if (updates.linkUrl !== post.linkUrl) {
      post.linkUrl = updates.linkUrl;
      bodyChanged = true;
    }
  }

  const previousImageUrl = post.imageUrl;
  if (updates.image !== undefined) {
    if (post.type !== 'image') {
      throw ApiError.badRequest('The photo can only be updated on image posts', [
        { field: 'image', message: 'Post type is not image' },
      ]);
    }
    post.imageUrl = await storeImage({
      owner: userId,
      post: post._id,
      data: updates.image.data,
    });
    bodyChanged = true;
  }

  post.editedAt = new Date();
  if (bodyChanged) {
    post.aiSummary = null;
  }

  try {
    await post.save();
  } catch (err) {
    if (post.imageUrl !== previousImageUrl) await deleteImageAt(post.imageUrl, userId);
    throw err;
  }
  if (post.imageUrl !== previousImageUrl) await deleteImageAt(previousImageUrl, userId);
  await notifyMentions({
    text: post.content,
    previous: previousContent,
    authorId: userId,
    postId: post._id,
  });
  await post.populate([
    { path: 'author', select: AUTHOR_SELECT },
    { path: 'community', select: COMMUNITY_SELECT },
  ]);

  const userVote = await getViewerVote(userId, post._id);
  return formatPostDto(post, userVote);
}

export async function deletePost({ postId, userId }) {
  const post = await Post.findById(postId).select('author community isDeleted isRemoved');
  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  if (String(post.author) !== String(userId)) {
    throw ApiError.forbidden('Only the post author can delete this post');
  }

  const previous = await Post.findOneAndUpdate(
    { _id: postId, isDeleted: false },
    { $set: { isDeleted: true, aiSummary: null } },
    { new: false }
  ).select('community isRemoved');

  if (previous) {
    await deletePostImages(post._id);
    await withdrawNotifications({ postId: post._id });
    if (!previous.isRemoved) {
      await Community.updateOne(
        { _id: previous.community, postCount: { $gt: 0 } },
        { $inc: { postCount: -1 } }
      );
    }
  }

  return {
    _id: String(post._id),
    isDeleted: true,
  };
}

export async function getPostCommunityForModeration(postId) {
  const post = await Post.findById(postId).select('community');
  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  const community = await Community.findById(post.community);
  if (!community) {
    throw ApiError.notFound('Community not found');
  }

  return community;
}

export async function moderateRemovePost({ postId, moderatorId, reason = null }) {
  const trimmedReason = reason && reason.trim() ? reason.trim() : null;

  const previous = await Post.findOneAndUpdate(
    { _id: postId, isRemoved: false },
    {
      $set: {
        isRemoved: true,
        aiSummary: null,
        removedBy: moderatorId,
        removedReason: trimmedReason,
      },
    },
    { new: false }
  ).select('community isDeleted');

  let post;
  if (previous) {
    await withdrawNotifications({ postId: previous._id });
    if (!previous.isDeleted) {
      await Community.updateOne(
        { _id: previous.community, postCount: { $gt: 0 } },
        { $inc: { postCount: -1 } }
      );
    }
    post = await Post.findById(postId)
      .populate('author', AUTHOR_SELECT)
      .populate('community', COMMUNITY_SELECT);
  } else {
    post = await Post.findOneAndUpdate(
      { _id: postId },
      {
        $set: {
          aiSummary: null,
          removedBy: moderatorId,
          removedReason: trimmedReason,
        },
      },
      { new: true }
    )
      .populate('author', AUTHOR_SELECT)
      .populate('community', COMMUNITY_SELECT);
    if (!post) {
      throw ApiError.notFound('Post not found');
    }
  }

  const userVote = await getViewerVote(moderatorId, post._id);
  return formatPostDto(post, userVote);
}

export async function summarizePost({ postId }) {
  const post = await Post.findById(postId).populate('community', COMMUNITY_SELECT).lean();

  if (!post) {
    throw ApiError.notFound('Post not found');
  }

  if (post.isDeleted || post.isRemoved) {
    throw ApiError.badRequest('Cannot summarize a deleted or removed post');
  }

  if (post.aiSummary?.text) {
    return {
      postId: String(post._id),
      summary: post.aiSummary.text,
      model: post.aiSummary.model || env.aiModel,
      generatedAt: post.aiSummary.generatedAt,
      cached: true,
    };
  }

  const trimmedTitle = (post.title || '').trim();
  const trimmedContent = (post.content || '').trim();
  const trimmedLinkUrl = (post.linkUrl || '').trim();
  const trimmedImageUrl = (post.imageUrl || '').trim();

  if (post.type === 'text' && !trimmedContent) {
    throw ApiError.badRequest('Post has no body text to summarize', [
      { field: 'content', message: 'Text post content is empty' },
    ]);
  }

  if (post.type === 'link' && !trimmedLinkUrl && !trimmedContent) {
    throw ApiError.badRequest('Post has no link or body content to summarize');
  }

  if (post.type === 'image' && !trimmedImageUrl && !trimmedContent) {
    throw ApiError.badRequest('Post has no image or body content to summarize');
  }

  const imageData = await readImageAt(trimmedImageUrl);

  const generated = await generatePostSummary({
    title: trimmedTitle,
    type: post.type,
    content: trimmedContent,
    linkUrl: trimmedLinkUrl,
    imageUrl: imageData ? '' : trimmedImageUrl,
    imageData,
    communityName: post.community?.name || '',
  });

  const summaryText = typeof generated?.text === 'string' ? generated.text.trim() : '';
  if (!summaryText) {
    throw ApiError.aiServiceError('AI summarization service returned an empty summary');
  }

  const model = generated.model || env.aiModel;
  const generatedAt = new Date();

  await Post.updateOne(
    { _id: post._id, isDeleted: false, isRemoved: false, editedAt: post.editedAt ?? null },
    {
      $set: {
        aiSummary: {
          text: summaryText,
          generatedAt,
          model,
        },
      },
    }
  );

  return {
    postId: String(post._id),
    summary: summaryText,
    model,
    generatedAt,
    cached: false,
  };
}
