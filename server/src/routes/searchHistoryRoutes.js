import { Router } from 'express';
import {
  addSearch,
  fetchSearchHistory,
  removeSearch,
  clearHistory,
} from '../controllers/searchHistoryController.js';
import { requireAuth } from '../schemas/middleware/auth.js';
import { validate, idParamSchema, z } from '../schemas/middleware/validate.js';

const addSearchBodySchema = z.object({
  query: z
    .string({ required_error: 'Search query is required' })
    .trim()
    .min(1, 'Search query is required')
    .max(100, 'Search query cannot exceed 100 characters'),
});

const router = Router();

router.use(requireAuth);

router.post('/', validate({ body: addSearchBodySchema }), addSearch);
router.get('/', fetchSearchHistory);
router.delete('/:id', validate({ params: idParamSchema }), removeSearch);
router.delete('/', clearHistory);

export default router;
