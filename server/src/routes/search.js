import { Router } from 'express';
import { getSearchResults } from '../controllers/searchController.js';
import { optionalAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { searchQuerySchema } from '../schemas/search.schema.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: searchQuerySchema }), getSearchResults);

export default router;
