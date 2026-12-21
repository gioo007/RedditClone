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
  patchGroup,
  postGroup,
  postInvites,
  postLeave,
  removeMember,
  removeMessage,
  startChat,
} from '../controllers/chat.controller.js';
import { requireAuth } from '../schemas/middleware/auth.js';
import {
  chatInviteRateLimiter,
  chatMessageRateLimiter,
  chatStartRateLimiter,
} from '../schemas/middleware/rateLimit.js';
import {
  cursorPaginationQuerySchema,
  idParamSchema,
  validate,
} from '../schemas/middleware/validate.js';
import {
  createGroupBodySchema,
  editMessageBodySchema,
  groupMemberParamsSchema,
  inviteToGroupBodySchema,
  listConversationsQuerySchema,
  messageParamsSchema,
  reactMessageBodySchema,
  renameGroupBodySchema,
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

router.post('/groups', validate({ body: createGroupBodySchema }), chatStartRateLimiter, postGroup);

router.patch(
  '/groups/:id',
  validate({ params: idParamSchema, body: renameGroupBodySchema }),
  patchGroup
);

router.post(
  '/groups/:id/invites',
  validate({ params: idParamSchema, body: inviteToGroupBodySchema }),
  chatInviteRateLimiter,
  postInvites
);

router.delete(
  '/groups/:id/members/:userId',
  validate({ params: groupMemberParamsSchema }),
  removeMember
);

router.post('/groups/:id/leave', validate({ params: idParamSchema }), postLeave);

export default router;
