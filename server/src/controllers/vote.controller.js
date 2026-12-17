import { castPostVote, castCommentVote } from '../services/vote.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function createVoteHandler(castFn) {
  return asyncHandler(async (req, res) => {
    const userId = req.user?._id ?? req.user?.id;
    if (!userId) {
      throw ApiError.unauthorized('Authentication required');
    }

    const { id: targetId } = req.params;
    const { value } = req.body ?? {};
    const result = await castFn(userId, targetId, value);

    return res.status(200).json({
      success: true,
      data: result,
    });
  });
}

/**
 * PUT /api/posts/:id/vote
 *
 * Creates, switches, or removes a post vote.
 */
export const votePost = createVoteHandler(castPostVote);

/**
 * PUT /api/comments/:id/vote
 *
 * Creates, switches, or removes a comment vote.
 */
export const voteComment = createVoteHandler(castCommentVote);
