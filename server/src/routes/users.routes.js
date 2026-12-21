import { Router } from 'express';
import { listSavedPostIds, listSavedPosts } from '../controllers/savedPost.controller.js';
import { getProfile, listComments, listPosts, updateMe } from '../controllers/users.controller.js';
import { optionalAuth, requireAuth } from '../schemas/middleware/auth.js';
import {
  cursorPaginationQuerySchema,
  postSortQuerySchema,
  validate,
  z,
} from '../schemas/middleware/validate.js';

const router = Router();

const usernameParams = z.object({
  username: z.string().regex(/^[a-zA-Z0-9_]{3,30}$/, 'Invalid username'),
});

const imageUrl = z
  .string()
  .trim()
  .max(500, 'URL cannot exceed 500 characters')
  .refine((v) => {
    if (v === '') return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Must be an http(s) URL');

const updateProfileBody = z
  .object({
    displayName: z.string().trim().max(50),
    bio: z.string().trim().max(500),
    avatarUrl: imageUrl,
    bannerUrl: imageUrl,
    notificationPrefs: z
      .object({ replies: z.boolean(), upvotes: z.boolean(), mentions: z.boolean() })
      .partial(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');

router.patch('/me', requireAuth, validate({ body: updateProfileBody }), updateMe);

router.get(
  '/me/saved',
  requireAuth,
  validate({ query: cursorPaginationQuerySchema }),
  listSavedPosts
);

router.get('/me/saved/ids', requireAuth, listSavedPostIds);

router.get('/:username', validate({ params: usernameParams }), getProfile);

router.get(
  '/:username/posts',
  optionalAuth,
  validate({ params: usernameParams, query: postSortQuerySchema }),
  listPosts
);

router.get(
  '/:username/comments',
  optionalAuth,
  validate({ params: usernameParams, query: cursorPaginationQuerySchema }),
  listComments
);

export default router;
