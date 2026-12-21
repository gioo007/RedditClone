import {
  acceptRequest,
  deleteMessage,
  editMessage,
  findConversationWith,
  getConversation,
  getMessageImage,
  getMessageInfo,
  ignoreRequest,
  listConversations,
  listMessages,
  markRead,
  reactToMessage,
  sendMessage,
  startConversation,
} from '../services/chat.service.js';
import {
  createGroup,
  inviteToGroup,
  leaveGroup,
  removeFromGroup,
  renameGroup,
} from '../services/chatGroup.service.js';
import { getUnreadSummary } from '../services/chatShared.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

export const startChat = asyncHandler(async (req, res) => {
  const { username, body, clientId } = req.body;
  const result = await startConversation({ userId: req.user._id, username, body, clientId });
  return ok(
    res,
    { conversation: result.conversation, message: result.message },
    result.created ? 201 : 200
  );
});

export const postMessage = asyncHandler(async (req, res) => {
  const { body, image, replyTo, clientId } = req.body;
  const result = await sendMessage({
    userId: req.user._id,
    conversationId: req.params.id,
    body,
    image,
    replyTo,
    clientId,
  });
  return ok(res, { message: result.message }, result.created ? 201 : 200);
});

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

export const getOneMessageImage = asyncHandler(async (req, res) => {
  const image = await getMessageImage({
    userId: req.user._id,
    conversationId: req.params.id,
    messageId: req.params.messageId,
  });
  res.set('Cache-Control', 'private, no-store');
  return ok(res, image);
});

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

export const putReaction = asyncHandler(async (req, res) =>
  ok(
    res,
    await reactToMessage({
      userId: req.user._id,
      conversationId: req.params.id,
      messageId: req.params.messageId,
      emoji: req.body.emoji,
    })
  )
);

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

export const getConversationWith = asyncHandler(async (req, res) =>
  ok(res, await findConversationWith({ userId: req.user._id, username: req.params.username }))
);

export const getOneConversation = asyncHandler(async (req, res) =>
  ok(res, await getConversation({ userId: req.user._id, conversationId: req.params.id }))
);

export const getMessages = asyncHandler(async (req, res) => {
  const { items, pagination } = await listMessages({
    userId: req.user._id,
    conversationId: req.params.id,
    cursor: req.query.cursor,
    limit: req.query.limit,
  });
  return res.status(200).json({ success: true, data: items, pagination });
});

export const postAccept = asyncHandler(async (req, res) =>
  ok(res, await acceptRequest({ userId: req.user._id, conversationId: req.params.id }))
);

export const postIgnore = asyncHandler(async (req, res) =>
  ok(res, await ignoreRequest({ userId: req.user._id, conversationId: req.params.id }))
);

export const postRead = asyncHandler(async (req, res) =>
  ok(res, await markRead({ userId: req.user._id, conversationId: req.params.id }))
);

export const postGroup = asyncHandler(async (req, res) => {
  const { name, usernames, clientId } = req.body;
  const { conversation, created } = await createGroup({
    userId: req.user._id,
    name,
    usernames,
    clientId,
  });
  return ok(res, { conversation }, created ? 201 : 200);
});

export const patchGroup = asyncHandler(async (req, res) =>
  ok(
    res,
    await renameGroup({
      userId: req.user._id,
      conversationId: req.params.id,
      name: req.body.name,
    })
  )
);

export const postInvites = asyncHandler(async (req, res) =>
  ok(
    res,
    await inviteToGroup({
      userId: req.user._id,
      conversationId: req.params.id,
      usernames: req.body.usernames,
    })
  )
);

export const removeMember = asyncHandler(async (req, res) =>
  ok(
    res,
    await removeFromGroup({
      userId: req.user._id,
      conversationId: req.params.id,
      targetId: req.params.userId,
    })
  )
);

export const postLeave = asyncHandler(async (req, res) =>
  ok(res, await leaveGroup({ userId: req.user._id, conversationId: req.params.id }))
);

export const getUnread = asyncHandler(async (req, res) =>
  ok(res, await getUnreadSummary(req.user._id))
);
