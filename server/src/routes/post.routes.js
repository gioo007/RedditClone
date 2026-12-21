import { Router } from 'express';
import { getGlobalPostsHandler } from '../controllers/feed.controller.js';
import {
  createPostHandler,
  deletePostHandler,
  getPostByIdHandler,
  loadPostCommunity,
  removePostHandler,
  summarizePostHandler,
  updatePostHandler,
} from '../controllers/post.controller.js';
import { savePost, unsavePost } from '../controllers/savedPost.controller.js';
import { optionalAuth, requireAuth, requireModerator } from '../schemas/middleware/auth.js';
import { aiSummaryRateLimiter } from '../schemas/middleware/rateLimit.js';
import { feedSortQuerySchema, validate } from '../schemas/middleware/validate.js';
import {
  communityNameParamSchema,
  createPostBodySchema,
  postIdParamSchema,
  removePostBodySchema,
  updatePostBodySchema,
} from '../schemas/validators/post.validator.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: feedSortQuerySchema }), getGlobalPostsHandler);

router.get('/:id', optionalAuth, validate({ params: postIdParamSchema }), getPostByIdHandler);

router.patch(
  '/:id',
  requireAuth,
  validate({ params: postIdParamSchema, body: updatePostBodySchema }),
  updatePostHandler
);

router.delete('/:id', requireAuth, validate({ params: postIdParamSchema }), deletePostHandler);

router.post(
  '/:id/remove',
  requireAuth,
  validate({ params: postIdParamSchema, body: removePostBodySchema }),
  loadPostCommunity,
  requireModerator,
  removePostHandler
);

router.post(
  '/:id/summary',
  requireAuth,
  validate({ params: postIdParamSchema }),
  aiSummaryRateLimiter,
  summarizePostHandler
);

router.put('/:id/save', requireAuth, validate({ params: postIdParamSchema }), savePost);

router.delete('/:id/save', requireAuth, validate({ params: postIdParamSchema }), unsavePost);

export const communityPostRoutes = Router();

communityPostRoutes.post(
  '/:name/posts',
  requireAuth,
  validate({ params: communityNameParamSchema, body: createPostBodySchema }),
  createPostHandler
);

export default router;
