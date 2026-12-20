import { Router } from 'express';
import {
  createCommunityHandler,
  getCommunityByNameHandler,
  joinCommunityHandler,
  leaveCommunityHandler,
  listCommunitiesHandler,
  listCommunityPostsHandler,
  loadCommunityByName,
  updateCommunityHandler,
} from '../controllers/community.controller.js';
import { createPostHandler } from '../controllers/post.controller.js';
import { optionalAuth, requireAuth, requireModerator } from '../schemas/middleware/auth.js';
import { postSortQuerySchema, validate } from '../schemas/middleware/validate.js';
import {
  communityNameParamSchema,
  createCommunityBodySchema,
  listCommunitiesQuerySchema,
  updateCommunityBodySchema,
} from '../schemas/validators/community.validator.js';
import { createPostBodySchema } from '../schemas/validators/post.validator.js';

const router = Router();

router.get(
  '/',
  optionalAuth,
  validate({ query: listCommunitiesQuerySchema }),
  listCommunitiesHandler
);

router.post(
  '/',
  requireAuth,
  validate({ body: createCommunityBodySchema }),
  createCommunityHandler
);

router.get(
  '/:name',
  optionalAuth,
  validate({ params: communityNameParamSchema }),
  getCommunityByNameHandler
);

router.patch(
  '/:name',
  requireAuth,
  validate({ params: communityNameParamSchema, body: updateCommunityBodySchema }),
  loadCommunityByName,
  requireModerator,
  updateCommunityHandler
);

router.post(
  '/:name/join',
  requireAuth,
  validate({ params: communityNameParamSchema }),
  joinCommunityHandler
);

router.post(
  '/:name/leave',
  requireAuth,
  validate({ params: communityNameParamSchema }),
  leaveCommunityHandler
);

router.get(
  '/:name/posts',
  optionalAuth,
  validate({ params: communityNameParamSchema, query: postSortQuerySchema }),
  listCommunityPostsHandler
);

router.post(
  '/:name/posts',
  requireAuth,
  validate({ params: communityNameParamSchema, body: createPostBodySchema }),
  createPostHandler
);

export default router;
