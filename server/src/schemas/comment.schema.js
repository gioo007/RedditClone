import { idParamSchema, objectIdSchema, voteBodySchema, z } from '../middleware/validate.js';

export const commentIdParamSchema = idParamSchema;
export const postIdParamSchema = idParamSchema;

export const listCommentsQuerySchema = z.object({
  sort: z.enum(['top', 'new']).default('top'),
});

export const createCommentBodySchema = z.object({
  content: z
    .string({ required_error: 'Comment content is required' })
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(10000, 'Comment cannot exceed 10,000 characters'),
  parentCommentId: objectIdSchema.nullable().optional().default(null),
});

export const updateCommentBodySchema = z.object({
  content: z
    .string({ required_error: 'Comment content is required' })
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(10000, 'Comment cannot exceed 10,000 characters'),
});

export const removeCommentBodySchema = z.object({
  reason: z.string().trim().max(300, 'Removal reason cannot exceed 300 characters').optional(),
});

export const voteCommentBodySchema = voteBodySchema;
