import { Router } from 'express';
import {
  addSearch,
  fetchSearchHistory,
  removeSearch,
  clearHistory,
} from '../controllers/searchHistoryController.js';
import { requireAuth } from '../schemas/middleware/auth.js';
import { validate, idParamSchema } from '../schemas/middleware/validate.js';

const router = Router();

router.use(requireAuth);

router.post('/', addSearch);
router.get('/', fetchSearchHistory);
router.delete('/:id', validate({ params: idParamSchema }), removeSearch);
router.delete('/', clearHistory);

export default router;