import * as savedPostService from '../services/savedPost.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const savePost = asyncHandler(async (req, res) => {
  const data = await savedPostService.savePost({ userId: req.user._id, postId: req.params.id });
  res.status(200).json({ success: true, data });
});

export const unsavePost = asyncHandler(async (req, res) => {
  const data = await savedPostService.unsavePost({ userId: req.user._id, postId: req.params.id });
  res.status(200).json({ success: true, data });
});

export const listSavedPosts = asyncHandler(async (req, res) => {
  const { items, pagination } = await savedPostService.listSavedPosts(req.user._id, req.query);
  res.status(200).json({ success: true, data: items, pagination });
});

export const listSavedPostIds = asyncHandler(async (req, res) => {
  const data = await savedPostService.listSavedPostIds(req.user._id);
  res.status(200).json({ success: true, data });
});
