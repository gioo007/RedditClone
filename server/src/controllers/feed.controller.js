import { getGlobalPosts, getHomeFeed } from '../services/feed.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getHomeFeedHandler = asyncHandler(async (req, res) => {
  const { sort, cursor, limit, seed } = req.query;
  const result = await getHomeFeed({
    viewerId: req.user?._id ?? null,
    sort,
    cursor,
    limit,
    seed,
  });

  if (sort === 'best' || sort === 'popular') {
    res.set('Cache-Control', 'no-store');
  }

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
});

export const getGlobalPostsHandler = asyncHandler(async (req, res) => {
  const { sort, cursor, limit, seed } = req.query;
  const result = await getGlobalPosts({
    viewerId: req.user?._id ?? null,
    sort,
    cursor,
    limit,
    seed,
  });

  if (sort === 'best' || sort === 'popular') {
    res.set('Cache-Control', 'no-store');
  }

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
});
