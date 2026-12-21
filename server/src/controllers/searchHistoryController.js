import {
  saveSearch,
  getSearchHistory,
  deleteSearch,
  clearSearchHistory,
} from '../services/searchHistoryService.js';

import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const addSearch = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { query } = req.body;

  const result = await saveSearch(userId, query);

  res.status(200).json({
    success: true,
    data: result,
  });
});
export const fetchSearchHistory = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const history = await getSearchHistory(userId);

  res.status(200).json({
    success: true,
    data: history,
  });
});
export const removeSearch = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { id } = req.params;

  const result = await deleteSearch(userId, id);

  if (!result) {
    throw ApiError.notFound('Search not found');
  }

  res.status(200).json({
    success: true,
    message: 'Search deleted successfully',
  });
});
export const clearHistory = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const result = await clearSearchHistory(userId);

  res.status(200).json({
    success: true,
    message: 'Search history cleared successfully',
    deletedCount: result.deletedCount,
  });
});
