import { cursorPaginationQuerySchema, z } from '../middleware/validate.js';
import { communityNameParamSchema, safeHttpUrl } from './post.validator.js';

export { communityNameParamSchema };

const optionalHttpUrl = z.union([safeHttpUrl, z.literal('')]);

const booleanQueryFlag = z
  .preprocess(
    (val) => {
      if (val === undefined || val === '') return false;
      if (val === true || val === 'true') return true;
      if (val === false || val === 'false') return false;
      return val;
    },
    z.boolean({ message: 'Must be true or false' })
  )
  .default(false);

export const communityRuleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Rule title is required')
    .max(100, 'Rule title cannot exceed 100 characters'),
  description: z
    .string()
    .trim()
    .max(500, 'Rule description cannot exceed 500 characters')
    .optional()
    .default(''),
});

export const listCommunitiesQuerySchema = cursorPaginationQuerySchema.extend({
  sort: z.enum(['members', 'new']).default('members'),
  memberOnly: booleanQueryFlag,
});

export const createCommunityBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Community name must be at least 3 characters')
    .max(21, 'Community name cannot exceed 21 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Community name may only contain letters, numbers, and underscores'),
  title: z
    .string()
    .trim()
    .min(1, 'Community title cannot be empty')
    .max(100, 'Community title cannot exceed 100 characters')
    .optional(),
  description: z
    .string()
    .trim()
    .max(500, 'Community description cannot exceed 500 characters')
    .optional()
    .default(''),
  iconUrl: optionalHttpUrl.optional().default(''),
  bannerUrl: optionalHttpUrl.optional().default(''),
  rules: z
    .array(communityRuleSchema)
    .max(20, 'A community cannot have more than 20 rules')
    .optional()
    .default([]),
});

export const updateCommunityBodySchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Community title cannot be empty')
      .max(100, 'Community title cannot exceed 100 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Community description cannot exceed 500 characters')
      .optional(),
    iconUrl: optionalHttpUrl.optional(),
    bannerUrl: optionalHttpUrl.optional(),
    rules: z
      .array(communityRuleSchema)
      .max(20, 'A community cannot have more than 20 rules')
      .optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.description !== undefined ||
      data.iconUrl !== undefined ||
      data.bannerUrl !== undefined ||
      data.rules !== undefined,
    {
      message:
        'At least one editable field (title, description, iconUrl, bannerUrl, or rules) must be provided',
    }
  );
