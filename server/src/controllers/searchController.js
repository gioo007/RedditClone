import { searchEntities } from '../services/searchService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getSearchResults = asyncHandler(async (req, res) => {
  const result = await searchEntities({
    q: req.query.q,
    type: req.query.type,
    cursor: req.query.cursor,
    limit: req.query.limit,
    userId: req.user?._id || null,
  });

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
});
