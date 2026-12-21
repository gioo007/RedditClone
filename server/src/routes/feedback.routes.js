import { Router } from 'express';
import { postFeedback } from '../controllers/feedback.controller.js';
import { createFeedbackBodySchema } from '../schemas/feedback.schema.js';
import { optionalAuth } from '../schemas/middleware/auth.js';
import { feedbackRateLimiter } from '../schemas/middleware/rateLimit.js';
import { validate } from '../schemas/middleware/validate.js';

const router = Router();

router.post(
  '/',
  optionalAuth,
  validate({ body: createFeedbackBodySchema }),
  feedbackRateLimiter,
  postFeedback
);

export default router;
