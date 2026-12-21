import { Router } from 'express';
import { getHomeFeedHandler } from '../controllers/feed.controller.js';
import { optionalAuth } from '../schemas/middleware/auth.js';
import { feedSortQuerySchema, validate } from '../schemas/middleware/validate.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: feedSortQuerySchema }), getHomeFeedHandler);

export default router;
