import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../api/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useChat, useChatEvent } from '../../context/ChatContext.jsx';
import { useHive } from '../../context/HiveContext.jsx';
import { dayLabel, startsNewDay } from '../../utils/chatDays.js';
import { chatImageCache, imageKey, imageSrc } from '../../utils/chatImage.js';
import {
  applyOptimisticReaction,
  applyReceipts,
  markDeleted,
  mergeLatestPage,
  mergeMessages,
  newClientId,
} from '../../utils/chatMessages.js';
import {
  conversationTitle,
  isGroup,
  memberCountText,
  showsSender,
  typingText,
} from '../../utils/groupChat.js';
import { createTypingNotifier } from '../../utils/typing.js';
import HexAvatar from '../HexAvatar.jsx';
import MembersDialog from './MembersDialog.jsx';
import MessageBubble from './MessageBubble.jsx';
import MessageComposer from './MessageComposer.jsx';
import MessageInfoDialog from './MessageInfoDialog.jsx';
import RequestBanner from './RequestBanner.jsx';

const PAGE_SIZE = 30;
const NEAR_BOTTOM_PX = 120;
const TYPING_TIMEOUT_MS = 6000;

const DIRECT_TYPIST = 'other';

function sendErrorText(err) {
  if (err?.statusCode === 429) return 'You are sending messages too fast. Wait a moment.';
  if (err?.code === 'CHAT_NOT_ACCEPTED') return 'This chat request has not been accepted yet.';
  return 'Message not sent. Check your connection and retry.';
}

export default function ConversationView({ conversationId }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { connectionEpoch, sendTyping } = useChat();
  const { pushToast } = useHive();
  const meId = user?._id ? String(user._id) : '';

  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [olderCursor, setOlderCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [typists, setTypists] = useState({});
  const [showMembers, setShowMembers] = useState(false);
  const [infoFor, setInfoFor] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const typingTimersRef = useRef(new Map());
  const steppingOutRef = useRef(false);
  const highlightTimerRef = useRef(null);
  const pendingReadRef = useRef(false);
  const reactionQueueRef = useRef(new Map());

  useEffect(() => () => clearTimeout(highlightTimerRef.current), []);
  useEffect(() => {
    setReplyingTo(null);
    setHighlightedId(null);
    pendingReadRef.current = false;
  }, [conversationId]);

  const typingNotifier = useMemo(
    () => createTypingNotifier({ send: (typing) => sendTyping(conversationId, typing) }),
    [conversationId, sendTyping]
  );
  useEffect(() => () => typingNotifier.stop(), [typingNotifier]);

  const stopTyping = useCallback((typistId) => {
    clearTimeout(typingTimersRef.current.get(typistId));
    typingTimersRef.current.delete(typistId);
    setTypists(({ [typistId]: _stopped, ...rest }) => rest);
  }, []);
  const showTyping = useCallback(
    (typistId, username) => {
      const timers = typingTimersRef.current;
      clearTimeout(timers.get(typistId));
      timers.set(
        typistId,
        setTimeout(() => stopTyping(typistId), TYPING_TIMEOUT_MS)
      );
      setTypists((prev) => ({ ...prev, [typistId]: username }));
    },
    [stopTyping]
  );
  useEffect(() => {
    const timers = typingTimersRef.current;
    setTypists({});
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [connectionEpoch, conversationId]);

  const closeInfo = useCallback(() => setInfoFor(null), []);
  const closeMembers = useCallback(() => setShowMembers(false), []);

  const scrollRef = useRef(null);
  const nearBottomRef = useRef(true);
  const restoreScrollRef = useRef(null);
  const loadedIdRef = useRef(null);
  const hasPageRef = useRef(false);
  const messagesRef = useRef(messages);
  const olderCursorRef = useRef(olderCursor);
  messagesRef.current = messages;
  olderCursorRef.current = olderCursor;

  const invited = isGroup(conversation) && conversation.status === 'pending';

  const markRead = useCallback(async () => {
    try {
      const res = await api.chat.markRead(conversationId);
      if (res?.data) setConversation(res.data);
    } catch {
      return;
    }
  }, [conversationId]);

  const prevInvitedRef = useRef({ conversationId: null, invited: false });

  const loadConversation = useCallback(
    async (isActive) => {
      const firstLoad = loadedIdRef.current !== conversationId;
      if (firstLoad) {
        setConversation(null);
        setMessages([]);
        setOlderCursor(null);
        setError(null);
        setLoading(true);
        nearBottomRef.current = true;
        hasPageRef.current = false;
      }

      try {
        const convRes = await api.chat.getConversation(conversationId);
        const unanswered = isGroup(convRes.data) && convRes.data.status === 'pending';
        if (isActive() && !unanswered) setConversation(convRes.data);
        const msgRes = unanswered
          ? { data: [] }
          : await api.chat.listMessages(conversationId, { limit: PAGE_SIZE });
        if (!isActive()) return;
        loadedIdRef.current = conversationId;
        if (unanswered) setConversation(convRes.data);
        const page = msgRes.data || [];
        const nextCursor = msgRes.pagination?.nextCursor || null;
        if (firstLoad) {
          setMessages(mergeMessages([], page));
          setOlderCursor(nextCursor);
        } else {
          const result = mergeLatestPage(messagesRef.current, page, {
            nextCursor,
            olderCursor: olderCursorRef.current,
            firstPage: !hasPageRef.current,
          });
          setMessages(result.messages);
          setOlderCursor(result.olderCursor);
        }
        hasPageRef.current = !unanswered;
        if (convRes.data?.unreadCount > 0) markRead();
      } catch (err) {
        if (isActive()) setError(err);
      } finally {
        if (isActive()) setLoading(false);
      }
    },
    [conversationId, markRead]
  );

  useEffect(() => {
    let active = true;
    loadConversation(() => active);
    return () => {
      active = false;
    };
  }, [loadConversation, connectionEpoch]);

  useEffect(() => {
    const prev = prevInvitedRef.current;
    prevInvitedRef.current = { conversationId, invited };
    if (prev.conversationId === conversationId && prev.invited && !invited) {
      let active = true;
      api.chat
        .listMessages(conversationId, { limit: PAGE_SIZE })
        .then((msgRes) => {
          if (!active) return;
          const page = msgRes.data || [];
          const nextCursor = msgRes.pagination?.nextCursor || null;
          const result = mergeLatestPage(messagesRef.current, page, {
            nextCursor,
            olderCursor: olderCursorRef.current,
            firstPage: !hasPageRef.current,
          });
          setMessages(result.messages);
          setOlderCursor(result.olderCursor);
          hasPageRef.current = true;
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [conversationId, invited]);

  useEffect(() => {
    function flushPendingRead() {
      if (!pendingReadRef.current) return;
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        pendingReadRef.current = false;
        markRead();
      }
    }
    window.addEventListener('focus', flushPendingRead);
    document.addEventListener('visibilitychange', flushPendingRead);
    return () => {
      window.removeEventListener('focus', flushPendingRead);
      document.removeEventListener('visibilitychange', flushPendingRead);
    };
  }, [markRead]);

  useChatEvent('chat:message', (payload) => {
    if (payload?.conversationId !== conversationId || !payload.message) return;
    setMessages((prev) => mergeMessages(prev, [payload.message]));
    if (payload.message.sender !== meId) {
      stopTyping(payload.message.senderUser ? payload.message.sender : DIRECT_TYPIST);
      const isViewing =
        typeof document === 'undefined' ||
        (document.visibilityState === 'visible' && document.hasFocus());
      if (isViewing) {
        pendingReadRef.current = false;
        markRead();
      } else {
        pendingReadRef.current = true;
      }
    }
  });

  useChatEvent('chat:typing', (payload) => {
    if (payload?.conversationId !== conversationId) return;
    const typistId = payload.userId || DIRECT_TYPIST;
    if (payload.typing) showTyping(typistId, payload.username || '');
    else stopTyping(typistId);
  });

  useChatEvent('chat:message-updated', (payload) => {
    if (payload?.conversationId !== conversationId || !payload.message) return;
    setMessages((prev) => mergeMessages(prev, [payload.message]));
  });

  useChatEvent('chat:receipts', (payload) => {
    if (payload?.conversationId !== conversationId) return;
    setMessages((prev) => applyReceipts(prev, payload.receipts));
  });

  useChatEvent('chat:message-deleted', (payload) => {
    if (payload?.conversationId !== conversationId) return;
    setMessages((prev) => markDeleted(prev, payload.messageId));
    setReplyingTo((current) => (current?._id === payload.messageId ? null : current));
  });

  useChatEvent('chat:conversation', (payload) => {
    if (payload?.conversation?._id === conversationId) setConversation(payload.conversation);
  });

  useChatEvent('chat:conversation-removed', (payload) => {
    if (payload?.conversationId !== conversationId || steppingOutRef.current) return;
    pushToast(invited ? 'This invite is no longer available' : 'You’re no longer in this group');
    navigate('/chat');
  });

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (restoreScrollRef.current) {
      const { height, top } = restoreScrollRef.current;
      el.scrollTop = el.scrollHeight - height + top;
      restoreScrollRef.current = null;
    } else if (nearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const loadOlder = useCallback(async () => {
    if (!olderCursor || loadingOlder) return;
    const el = scrollRef.current;
    setLoadingOlder(true);
    try {
      const res = await api.chat.listMessages(conversationId, {
        limit: PAGE_SIZE,
        cursor: olderCursor,
      });
      if (el) restoreScrollRef.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((prev) => mergeMessages(prev, res.data || []));
      setOlderCursor(res.pagination?.nextCursor || null);
    } catch {
      pushToast('Couldn’t load older messages', 'danger');
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, olderCursor, loadingOlder, pushToast]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (el.scrollTop < 80) loadOlder();
  }

  async function editMessage(message, text) {
    try {
      const res = await api.chat.editMessage(conversationId, message._id, text);
      setMessages((prev) => mergeMessages(prev, [res.data.message]));
      return true;
    } catch (err) {
      pushToast(
        err?.statusCode === 429
          ? 'You are sending messages too fast. Wait a moment.'
          : 'Couldn’t save your edit. Please try again.',
        'danger'
      );
      return false;
    }
  }

  async function deleteMessage(message) {
    if (!window.confirm('Delete this message for everyone?')) return;
    try {
      await api.chat.deleteMessage(conversationId, message._id);
      setMessages((prev) => markDeleted(prev, message._id));
      setReplyingTo((current) => (current?._id === message._id ? null : current));
    } catch {
      pushToast('Couldn’t delete the message. Please try again.', 'danger');
    }
  }

  function reactToMessage(message, emoji) {
    const msgId = message._id;
    const prevQueue = reactionQueueRef.current.get(msgId) || Promise.resolve();
    const currentMsg = messagesRef.current.find((m) => m._id === msgId) || message;
    const previousEmoji =
      (currentMsg.reactions || []).find((r) => String(r.user) === meId)?.emoji ?? null;
    setMessages((prev) => applyOptimisticReaction(prev, msgId, meId, emoji));

    const next = prevQueue
      .catch(() => {})
      .then(async () => {
        try {
          const res = await api.chat.react(conversationId, msgId, emoji);
          if (res?.data?.message) {
            setMessages((prev) => mergeMessages(prev, [res.data.message]));
          }
        } catch (err) {
          setMessages((prev) => applyOptimisticReaction(prev, msgId, meId, previousEmoji));
          pushToast(
            err?.statusCode === 429
              ? 'You are reacting too fast. Wait a moment.'
              : 'Couldn’t update your reaction. Please try again.',
            'danger'
          );
        }
      });
    reactionQueueRef.current.set(msgId, next);
    return next;
  }

  function jumpToMessage(targetId) {
    if (!targetId) return;
    const node = document.getElementById(`msg-${targetId}`);
    if (!node) {
      pushToast('Original message is further up — scroll up to load older messages');
      return;
    }
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedId(targetId);
    clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId((current) => (current === targetId ? null : current));
    }, 1800);
  }

  async function deliver(text, clientId, picture = null, replyTarget = null) {
    typingNotifier.stop();
    const tempId = `tmp-${clientId}`;
    const replySnapshot = replyTarget
      ? {
          _id: replyTarget._id,
          sender: replyTarget.sender,
          body: replyTarget.deleted ? '' : replyTarget.body || '',
          image: Boolean(replyTarget.image) && !replyTarget.deleted,
          deleted: Boolean(replyTarget.deleted),
        }
      : null;
    const optimistic = {
      _id: tempId,
      clientId,
      conversation: conversationId,
      sender: meId,
      body: text,
      image: picture && { width: picture.width, height: picture.height },
      picture,
      replyTo: replySnapshot,
      reactions: [],
      createdAt: new Date().toISOString(),
      pending: true,
    };
    if (picture) chatImageCache.put(imageKey(optimistic), Promise.resolve(imageSrc(picture)));
    nearBottomRef.current = true;
    setMessages((prev) =>
      mergeMessages(
        prev.filter((m) => m._id !== tempId),
        [optimistic]
      )
    );
    try {
      const res = await api.chat.send(conversationId, {
        body: text,
        clientId,
        ...(replyTarget?._id ? { replyTo: replyTarget._id } : {}),
        ...(picture && {
          image: { data: picture.data, width: picture.width, height: picture.height },
        }),
      });
      setMessages((prev) => mergeMessages(prev, [res.data.message]));
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m._id === tempId ? { ...m, pending: false, failed: true } : m))
      );
      pushToast(sendErrorText(err), 'danger');
    }
  }

  async function answer(action) {
    setBusy(true);
    steppingOutRef.current = action === 'ignore';
    try {
      const res = await api.chat[action](conversationId);
      setConversation(res.data);
      if (action === 'ignore') {
        pushToast(isGroup(conversation) ? 'Invite ignored' : 'Chat request ignored');
        navigate('/chat?tab=requests');
      } else {
        pushToast(
          isGroup(conversation) ? `You joined ${conversation.name}` : 'Chat request accepted'
        );
      }
    } catch {
      steppingOutRef.current = false;
      pushToast('Something went wrong. Please try again.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function leaveGroup() {
    steppingOutRef.current = true;
    try {
      await api.chat.leaveGroup(conversationId);
    } catch (err) {
      steppingOutRef.current = false;
      throw err;
    }
    navigate('/chat');
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-bold text-hive-ink">
          {error.statusCode === 404 ? 'Chat not found' : 'Couldn’t load this chat'}
        </p>
        <Link to="/chat" className="mt-2 text-xs font-bold text-hive-honey hover:underline">
          Back to chats
        </Link>
      </div>
    );
  }

  const other = conversation?.otherUser || {};
  const group = isGroup(conversation);
  const title = conversation ? conversationTitle(conversation) : '';
  const typingNames = Object.values(typists).map((username) => username || other.username);
  const canSend = conversation?.status === 'accepted';

  function replyAuthorFor(senderId, { composer = false } = {}) {
    if (!senderId) return composer ? 'message' : 'Message';
    if (String(senderId) === meId) return composer ? 'yourself' : 'You';
    if (group) {
      const member = conversation?.members?.find((m) => String(m?._id) === String(senderId));
      if (member?.username) return `u/${member.username}`;
      const fromMsg = messages.find(
        (m) => String(m.sender) === String(senderId) && m.senderUser?.username
      );
      if (fromMsg?.senderUser?.username) return `u/${fromMsg.senderUser.username}`;
      return composer ? 'member' : 'Member';
    }
    return other.username ? `u/${other.username}` : composer ? 'message' : 'Message';
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-hive-border px-3 py-2.5">
        <Link
          to="/chat"
          className="flex h-9 w-9 items-center justify-center rounded-full text-base font-bold text-hive-secondary transition active:scale-95 hover:bg-hive-recessed md:hidden"
          aria-label="Back to chats"
        >
          ←
        </Link>
        {group && (
          <>
            <HexAvatar name={title} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-hive-ink">{title}</p>
              <p className="text-[11px] text-hive-muted">
                {memberCountText(conversation.memberCount)}
              </p>
            </div>
            {canSend && (
              <button
                type="button"
                onClick={() => setShowMembers(true)}
                className="shrink-0 rounded-full border border-hive-border px-3 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
              >
                Members
              </button>
            )}
          </>
        )}
        {conversation && !group && (
          <Link to={`/u/${other.username}`} className="flex min-w-0 items-center gap-2.5">
            <HexAvatar name={other.displayName || other.username} src={other.avatarUrl} />
            <span className="truncate text-sm font-bold text-hive-ink hover:underline">
              u/{other.username}
            </span>
          </Link>
        )}
        {!conversation && <div className="h-8 w-40 animate-pulse rounded-lg bg-hive-recessed" />}
      </div>

      {conversation && (
        <RequestBanner
          conversation={conversation}
          busy={busy}
          onAccept={() => answer('accept')}
          onIgnore={() => answer('ignore')}
        />
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-4"
      >
        {olderCursor && (
          <div className="text-center">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="text-xs font-bold text-hive-honey hover:underline disabled:opacity-50"
            >
              {loadingOlder ? 'Loading…' : 'Load older messages'}
            </button>
          </div>
        )}
        {loading && <p className="text-center text-xs text-hive-muted">Loading messages…</p>}
        {messages.map((message, index) => (
          <Fragment key={message._id}>
            {startsNewDay(message, messages[index - 1]) && (
              <div className="flex items-center gap-3 py-2">
                <span aria-hidden="true" className="h-px flex-1 bg-hive-border" />
                <time
                  dateTime={message.createdAt}
                  className="text-[11px] font-bold text-hive-muted"
                >
                  {dayLabel(message.createdAt)}
                </time>
                <span aria-hidden="true" className="h-px flex-1 bg-hive-border" />
              </div>
            )}
            <MessageBubble
              message={message}
              own={message.sender === meId}
              senderName={
                group && showsSender(message, messages[index - 1], meId)
                  ? message.senderUser?.username
                  : ''
              }
              meId={meId}
              otherUsername={other.username}
              replyAuthorLabel={message.replyTo ? replyAuthorFor(message.replyTo.sender) : ''}
              canInteract={canSend}
              highlighted={highlightedId === message._id}
              onRetry={(failed) =>
                deliver(failed.body, failed.clientId, failed.picture, failed.replyTo)
              }
              onInfo={setInfoFor}
              onEdit={editMessage}
              onDelete={deleteMessage}
              onReply={setReplyingTo}
              onReact={reactToMessage}
              onJumpToMessage={jumpToMessage}
            />
          </Fragment>
        ))}
      </div>

      <div className="h-5 px-4 text-[11px] italic text-hive-muted" aria-live="polite">
        {canSend ? typingText(typingNames) : ''}
      </div>

      <MessageComposer
        disabled={!canSend}
        allowImages
        replyingTo={replyingTo}
        replyAuthorLabel={replyingTo ? replyAuthorFor(replyingTo.sender, { composer: true }) : ''}
        onCancelReply={() => setReplyingTo(null)}
        onSend={(text, picture) => {
          const target = replyingTo;
          setReplyingTo(null);
          deliver(text, newClientId(), picture, target);
        }}
        onTyping={(hasText) => (hasText ? typingNotifier.typed() : typingNotifier.stop())}
        placeholder={canSend ? `Message ${title}` : 'You can send messages once accepted'}
      />
      {infoFor && (
        <MessageInfoDialog
          conversationId={conversationId}
          message={infoFor}
          group={group}
          onClose={closeInfo}
        />
      )}
      {showMembers && group && (
        <MembersDialog
          conversation={conversation}
          meId={meId}
          onChanged={setConversation}
          onLeave={leaveGroup}
          onClose={closeMembers}
        />
      )}
    </div>
  );
}
