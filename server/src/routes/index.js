import { Router } from 'express';
import authRoutes from './auth.routes.js';
import communityRoutes from './community.routes.js';
import feedRoutes from './feed.routes.js';
import healthRoutes from './health.routes.js';
import postRoutes from './post.routes.js';
import commentRoutes, { postCommentsRouter } from './comments.js';
import healthRoutes from './health.routes.js';
import postRoutes, { communityPostRoutes } from './post.routes.js';
import searchRoutes from './search.js';
import usersRoutes from './users.routes.js';
import voteRoutes from './vote.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/communities', communityRoutes);
router.use('/feed', feedRoutes);
router.use('/posts', postRoutes);
router.use('/', voteRoutes);

// Remaining track mount points reserved by docs/openapi.yaml:
// /search, /comments
router.use('/search', searchRoutes);
router.use('/posts/:id/comments', postCommentsRouter);
router.use('/posts', postRoutes);
router.use('/comments', commentRoutes);
router.use('/communities', communityPostRoutes);
router.use('/', voteRoutes);

// Remaining track mount points reserved by docs/openapi.yaml:
// /communities (other routes), /feed

export default router;
