import {
  createComment,
  deleteOwnComment,
  listCommentsByPost,
  removeCommentAsModerator,
  updateComment,
  voteOnComment,
} from '../services/commentService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getPostComments = asyncHandler(async (req, res) => {
  const comments = await listCommentsByPost({
    postId: req.params.id,
    sort: req.query.sort,
    userId: req.user?._id || null,
  });

  res.status(200).json({
    success: true,
    data: comments,
  });
});

export const postComment = asyncHandler(async (req, res) => {
  const comment = await createComment({
    postId: req.params.id,
    userId: req.user._id,
    content: req.body.content,
    parentCommentId: req.body.parentCommentId ?? null,
  });

  res.status(201).json({
    success: true,
    data: comment,
  });
});

export const patchComment = asyncHandler(async (req, res) => {
  const comment = await updateComment({
    commentId: req.params.id,
    userId: req.user._id,
    content: req.body.content,
  });

  res.status(200).json({
    success: true,
    data: comment,
  });
});

export const removeOwnComment = asyncHandler(async (req, res) => {
  const comment = await deleteOwnComment({
    commentId: req.params.id,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    data: comment,
  });
});

export const moderatorRemoveComment = asyncHandler(async (req, res) => {
  const comment = await removeCommentAsModerator({
    commentId: req.params.id,
    userId: req.user._id,
    reason: req.body.reason ?? null,
  });

  res.status(200).json({
    success: true,
    data: comment,
  });
});

export const putCommentVote = asyncHandler(async (req, res) => {
  const result = await voteOnComment({
    commentId: req.params.id,
    userId: req.user._id,
    value: req.body.value,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});
