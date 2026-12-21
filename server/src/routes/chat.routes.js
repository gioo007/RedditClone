import { Router } from 'express';
import {
  getConversations,
  getConversationWith,
  getMessages,
  getOneConversation,
  getOneMessageImage,
  getOneMessageInfo,
  getUnread,
  postAccept,
  postIgnore,
  postMessage,
  patchMessage,
  putReaction,
  postRead,
  removeMessage,
  startChat,
} from '../controllers/chat.controller.js';
import { requireAuth } from '../schemas/middleware/auth.js';
import { chatMessageRateLimiter, chatStartRateLimiter } from '../schemas/middleware/rateLimit.js';
import {
  cursorPaginationQuerySchema,
  idParamSchema,
  validate,
} from '../schemas/middleware/validate.js';
import {
  editMessageBodySchema,
  listConversationsQuerySchema,
  messageParamsSchema,
  reactMessageBodySchema,
  sendMessageBodySchema,
  startChatBodySchema,
  usernameParamSchema,
} from '../schemas/chat.schema.js';

const router = Router();

router.use(requireAuth);

router.get('/unread', getUnread);

router.get('/conversations', validate({ query: listConversationsQuerySchema }), getConversations);

router.post(
  '/conversations',
  validate({ body: startChatBodySchema }),
  chatStartRateLimiter,
  startChat
);

router.get(
  '/conversations/with/:username',
  validate({ params: usernameParamSchema }),
  getConversationWith
);

router.get('/conversations/:id', validate({ params: idParamSchema }), getOneConversation);

router.get(
  '/conversations/:id/messages',
  validate({ params: idParamSchema, query: cursorPaginationQuerySchema }),
  getMessages
);

router.post(
  '/conversations/:id/messages',
  validate({ params: idParamSchema, body: sendMessageBodySchema }),
  chatMessageRateLimiter,
  postMessage
);

router.get(
  '/conversations/:id/messages/:messageId',
  validate({ params: messageParamsSchema }),
  getOneMessageInfo
);

router.get(
  '/conversations/:id/messages/:messageId/image',
  validate({ params: messageParamsSchema }),
  getOneMessageImage
);

router.patch(
  '/conversations/:id/messages/:messageId',
  validate({ params: messageParamsSchema, body: editMessageBodySchema }),
  chatMessageRateLimiter,
  patchMessage
);

router.put(
  '/conversations/:id/messages/:messageId/reaction',
  validate({ params: messageParamsSchema, body: reactMessageBodySchema }),
  chatMessageRateLimiter,
  putReaction
);

router.delete(
  '/conversations/:id/messages/:messageId',
  validate({ params: messageParamsSchema }),
  removeMessage
);

router.post('/conversations/:id/accept', validate({ params: idParamSchema }), postAccept);
router.post('/conversations/:id/ignore', validate({ params: idParamSchema }), postIgnore);
router.post('/conversations/:id/read', validate({ params: idParamSchema }), postRead);

export default router;
