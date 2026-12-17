import { cursorPaginationQuerySchema, z } from '../middleware/validate.js';

export const searchQuerySchema = cursorPaginationQuerySchema.extend({
  q: z
    .string({ required_error: 'Search query is required' })
    .trim()
    .min(1, 'Search query must contain at least 1 non-whitespace character')
    .max(100, 'Search query cannot exceed 100 characters'),
  type: z.enum(['all', 'communities', 'users']).default('all'),
});
