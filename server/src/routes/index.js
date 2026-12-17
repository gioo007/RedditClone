import { Router } from 'express';
import commentRoutes, { postCommentsRouter } from './comments.js';
import healthRoutes from './health.routes.js';
import searchRoutes from './search.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/search', searchRoutes);
router.use('/comments', commentRoutes);
router.use('/posts/:id/comments', postCommentsRouter);

// Remaining track mount points reserved by docs/openapi.yaml:
// Phase 2 (Member B): /auth, /users, /communities
// Phase 3 (Member C): /feed, /posts

export default router;
