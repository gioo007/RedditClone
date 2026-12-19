import { Router } from 'express';
import { getSearchResults } from '../controllers/searchController.js';
import { optionalAuth } from '../schemas/middleware/auth.js';
import { validate } from '../schemas/middleware/validate.js';
import { searchQuerySchema } from '../schemas/search.schema.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: searchQuerySchema }), getSearchResults);

export default router;
