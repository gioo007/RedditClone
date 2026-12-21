import { ALLOWED_REACTIONS } from '../models/Message.js';
import { MAX_CHAT_IMAGE_BYTES } from '../utils/chatImage.js';
import { cursorPaginationQuerySchema, objectIdSchema, z } from './middleware/validate.js';

const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4;
const MAX_IMAGE_SIDE = 4096;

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

const imageSide = z.number().int().min(1).max(MAX_IMAGE_SIDE);

const messageImage = z.object({
  data: z.string().min(1).max(MAX_IMAGE_BASE64_LENGTH, 'The image is too large'),
  width: imageSide,
  height: imageSide,
});

export const sendMessageBodySchema = z
  .object({
    body: z.string().trim().max(2000, 'Message cannot exceed 2000 characters').default(''),
    image: messageImage.optional(),
    replyTo: objectIdSchema.optional(),
    clientId,
  })
  .refine((message) => message.body.length > 0 || message.image, {
    path: ['body'],
    message: 'Message cannot be empty',
  });

export const editMessageBodySchema = z.object({
  body: messageBody,
});

export const reactMessageBodySchema = z.object({
  emoji: z.enum(ALLOWED_REACTIONS).nullable(),
});

export const listConversationsQuerySchema = cursorPaginationQuerySchema.extend({
  folder: z.enum(['chats', 'requests']).default('chats'),
});

export const usernameParamSchema = z.object({
  username: z.string().trim().min(1).max(30),
});
