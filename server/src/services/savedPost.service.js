import mongoose from 'mongoose';
import { Post, SavedPost } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';
import { AUTHOR_SELECT, COMMUNITY_SELECT, formatPostDto } from './post.service.js';
import { getUserVotesMap } from './vote.service.js';

const DUPLICATE_KEY_ERROR = 11000;

export async function savePost({ userId, postId }) {
  const post = await Post.exists({ _id: postId, isDeleted: false, isRemoved: false });
  if (!post) throw ApiError.notFound('Post not found');

  try {
    await SavedPost.updateOne(
      { user: userId, post: postId },
      { $setOnInsert: { user: userId, post: postId } },
      { upsert: true }
    );
  } catch (err) {
    if (err?.code !== DUPLICATE_KEY_ERROR) throw err;
  }
  return { postId: String(postId), saved: true };
}

export async function unsavePost({ userId, postId }) {
  await SavedPost.deleteOne({ user: userId, post: postId });
  return { postId: String(postId), saved: false };
}

function visibleSaves(userId, { cursorFilter = {}, sortSpec, postFields }) {
  return [
    { $match: { user: new mongoose.Types.ObjectId(String(userId)), ...cursorFilter } },
    { $sort: sortSpec },
    {
      $lookup: {
        from: Post.collection.name,
        localField: 'post',
        foreignField: '_id',
        pipeline: [
          { $match: { isDeleted: false, isRemoved: false } },
          ...(postFields ? [{ $project: postFields }] : []),
        ],
        as: 'post',
      },
    },
    { $unwind: '$post' },
  ];
}

export async function listSavedPostIds(userId) {
  const { sortSpec } = buildCursorSortAndFilter({ sort: 'new' });
  const saves = await SavedPost.aggregate(
    visibleSaves(userId, { sortSpec, postFields: { _id: 1 } })
  );
  return saves.map((save) => String(save.post._id));
}

export async function listSavedPosts(userId, query) {
  const { limit, cursor } = parsePaginationParams(query);
  const { sortSpec, cursorFilter } = buildCursorSortAndFilter({ sort: 'new', cursor });

  const saves = await SavedPost.aggregate([
    ...visibleSaves(userId, { cursorFilter, sortSpec }),
    { $limit: limit + 1 },
  ]);
  const hasMore = saves.length > limit;
  const page = saves.slice(0, limit);
  const last = page[page.length - 1];

  const posts = await Post.populate(
    page.map((save) => save.post),
    [
      { path: 'author', select: AUTHOR_SELECT },
      { path: 'community', select: COMMUNITY_SELECT },
    ]
  );
  const votes = await getUserVotesMap({
    userId,
    targetType: 'Post',
    targetIds: posts.map((post) => post._id),
  });

  return {
    items: posts.map((post) => formatPostDto(post, votes.get(String(post._id)) || 0)),
    pagination: {
      nextCursor: hasMore ? encodeCursor({ value: last.createdAt, id: last._id }) : null,
      hasMore,
      limit,
    },
  };
}
