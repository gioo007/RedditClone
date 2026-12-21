import { cursorPaginationQuerySchema, objectIdSchema, z } from './middleware/validate.js';

export const messageParamsSchema = z.object({
  id: objectIdSchema,
  messageId: objectIdSchema,
});

const messageBody = z
  .string()
  .trim()
  .min(1, 'Message cannot be empty')
  .max(2000, 'Message cannot exceed 2000 characters');

const clientId = z
  .string()
  .trim()
  .min(8, 'clientId must be at least 8 characters')
  .max(64, 'clientId cannot exceed 64 characters');

export const startChatBodySchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(30),
  body: messageBody,
  clientId,
});

export const sendMessageBodySchema = z.object({
  body: messageBody,
  clientId,
});

export const editMessageBodySchema = z.object({
  body: messageBody,
});

export const listConversationsQuerySchema = cursorPaginationQuerySchema.extend({
  folder: z.enum(['chats', 'requests']).default('chats'),
});

export const usernameParamSchema = z.object({
  username: z.string().trim().min(1).max(30),
});
