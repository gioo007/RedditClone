import { FEEDBACK_CATEGORIES } from '../models/Feedback.js';
import { z } from './middleware/validate.js';

export const createFeedbackBodySchema = z
  .object({
    category: z.enum(FEEDBACK_CATEGORIES),
    subject: z
      .string()
      .trim()
      .min(3, 'Subject must be at least 3 characters')
      .max(140, 'Subject cannot exceed 140 characters'),
    message: z
      .string()
      .trim()
      .min(10, 'Description must be at least 10 characters')
      .max(2000, 'Description cannot exceed 2000 characters'),
    pageUrl: z.string().trim().max(500).optional().default(''),
    contactEmail: z
      .string()
      .trim()
      .max(254)
      .optional()
      .default('')
      .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
        message: 'Please provide a valid email address',
      }),
  })
  .strict();
