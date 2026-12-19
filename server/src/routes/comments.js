import { Router } from 'express';
import {
  getPostComments,
  moderatorRemoveComment,
  patchComment,
  postComment,
  removeOwnComment,
} from '../controllers/commentController.js';
import { optionalAuth, requireAuth } from '../schemas/middleware/auth.js';
import { validate } from '../schemas/middleware/validate.js';
import {
  commentIdParamSchema,
  createCommentBodySchema,
  listCommentsQuerySchema,
  postIdParamSchema,
  removeCommentBodySchema,
  updateCommentBodySchema,
} from '../schemas/comment.schema.js';

/**
 * Post-scoped comment routes mounted at `/api/posts/:id/comments`.
 */
export const postCommentsRouter = Router({ mergeParams: true });

postCommentsRouter.get(
  '/',
  optionalAuth,
  validate({ params: postIdParamSchema, query: listCommentsQuerySchema }),
  getPostComments
);

postCommentsRouter.post(
  '/',
  requireAuth,
  validate({ params: postIdParamSchema, body: createCommentBodySchema }),
  postComment
);

/**
 * Comment-scoped routes mounted at `/api/comments`.
 */
const router = Router();

router.patch(
  '/:id',
  requireAuth,
  validate({ params: commentIdParamSchema, body: updateCommentBodySchema }),
  patchComment
);

router.delete('/:id', requireAuth, validate({ params: commentIdParamSchema }), removeOwnComment);

router.post(
  '/:id/remove',
  requireAuth,
  validate({ params: commentIdParamSchema, body: removeCommentBodySchema }),
  moderatorRemoveComment
);

export default router;
