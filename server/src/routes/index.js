import { Router } from 'express';
import authRoutes from './auth.routes.js';
import chatRoutes from './chat.routes.js';
import commentRoutes, { postCommentsRouter } from './comments.js';
import communityRoutes from './community.routes.js';
import feedRoutes from './feed.routes.js';
import feedbackRoutes from './feedback.routes.js';
import healthRoutes from './health.routes.js';
import imageRoutes from './image.routes.js';
import notificationRoutes from './notification.routes.js';
import postRoutes from './post.routes.js';
import searchRoutes from './search.js';
import searchHistoryRoutes from './searchHistoryRoutes.js';
import usersRoutes from './users.routes.js';
import voteRoutes from './vote.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/images', imageRoutes);
router.use('/communities', communityRoutes);
router.use('/feed', feedRoutes);
router.use('/posts', postRoutes);
router.use('/posts/:id/comments', postCommentsRouter);
router.use('/comments', commentRoutes);
router.use('/search', searchRoutes);
router.use('/search-history', searchHistoryRoutes);
router.use('/chat', chatRoutes);
router.use('/notifications', notificationRoutes);
router.use('/feedback', feedbackRoutes);
router.use('/', voteRoutes);

export default router;
