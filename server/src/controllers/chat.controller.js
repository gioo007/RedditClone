import {
  acceptRequest,
  deleteMessage,
  editMessage,
  findConversationWith,
  getConversation,
  getMessageInfo,
  getUnreadSummary,
  ignoreRequest,
  listConversations,
  listMessages,
  markRead,
  sendMessage,
  startConversation,
} from '../services/chat.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

/**
 * POST /api/chat/conversations
 * Starts a chat (first message becomes a pending request). 201 when new, 200 when repeated.
 */
export const startChat = asyncHandler(async (req, res) => {
  const { username, body, clientId } = req.body;
  const result = await startConversation({ userId: req.user._id, username, body, clientId });
  return ok(
    res,
    { conversation: result.conversation, message: result.message },
    result.created ? 201 : 200
  );
});

/**
 * POST /api/chat/conversations/:id/messages
 * Sends a message. Idempotent per clientId: 201 when new, 200 when repeated.
 */
export const postMessage = asyncHandler(async (req, res) => {
  const { body, clientId } = req.body;
  const result = await sendMessage({
    userId: req.user._id,
    conversationId: req.params.id,
    body,
    clientId,
  });
  return ok(res, { message: result.message }, result.created ? 201 : 200);
});

/**
 * GET /api/chat/conversations/:id/messages/:messageId
 * Sent, delivered, seen and edited times of the caller's own message.
 */
export const getOneMessageInfo = asyncHandler(async (req, res) =>
  ok(
    res,
    await getMessageInfo({
      userId: req.user._id,
      conversationId: req.params.id,
      messageId: req.params.messageId,
    })
  )
);

/**
 * PATCH /api/chat/conversations/:id/messages/:messageId
 * Changes the text of the caller's own message.
 */
export const patchMessage = asyncHandler(async (req, res) =>
  ok(
    res,
    await editMessage({
      userId: req.user._id,
      conversationId: req.params.id,
      messageId: req.params.messageId,
      body: req.body.body,
    })
  )
);

/**
 * DELETE /api/chat/conversations/:id/messages/:messageId
 * Deletes the caller's own message for everyone. Repeating it is fine (200).
 */
export const removeMessage = asyncHandler(async (req, res) =>
  ok(
    res,
    await deleteMessage({
      userId: req.user._id,
      conversationId: req.params.id,
      messageId: req.params.messageId,
    })
  )
);

/** GET /api/chat/conversations?folder=chats|requests */
export const getConversations = asyncHandler(async (req, res) => {
  const { folder, cursor, limit } = req.query;
  const { items, pagination } = await listConversations({
    userId: req.user._id,
    folder,
    cursor,
    limit,
  });
  return res.status(200).json({ success: true, data: items, pagination });
});

/** GET /api/chat/conversations/with/:username */
export const getConversationWith = asyncHandler(async (req, res) =>
  ok(res, await findConversationWith({ userId: req.user._id, username: req.params.username }))
);

/** GET /api/chat/conversations/:id */
export const getOneConversation = asyncHandler(async (req, res) =>
  ok(res, await getConversation({ userId: req.user._id, conversationId: req.params.id }))
);

/** GET /api/chat/conversations/:id/messages (newest first) */
export const getMessages = asyncHandler(async (req, res) => {
  const { items, pagination } = await listMessages({
    userId: req.user._id,
    conversationId: req.params.id,
    cursor: req.query.cursor,
    limit: req.query.limit,
  });
  return res.status(200).json({ success: true, data: items, pagination });
});

/** POST /api/chat/conversations/:id/accept */
export const postAccept = asyncHandler(async (req, res) =>
  ok(res, await acceptRequest({ userId: req.user._id, conversationId: req.params.id }))
);

/** POST /api/chat/conversations/:id/ignore */
export const postIgnore = asyncHandler(async (req, res) =>
  ok(res, await ignoreRequest({ userId: req.user._id, conversationId: req.params.id }))
);

/** POST /api/chat/conversations/:id/read */
export const postRead = asyncHandler(async (req, res) =>
  ok(res, await markRead({ userId: req.user._id, conversationId: req.params.id }))
);

/** GET /api/chat/unread */
export const getUnread = asyncHandler(async (req, res) =>
  ok(res, await getUnreadSummary(req.user._id))
);
