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
import { createTypingNotifier } from '../../utils/typing.js';
import HexAvatar from '../HexAvatar.jsx';
import MessageBubble from './MessageBubble.jsx';
import MessageComposer from './MessageComposer.jsx';
import MessageInfoDialog from './MessageInfoDialog.jsx';
import RequestBanner from './RequestBanner.jsx';

const PAGE_SIZE = 30;
const NEAR_BOTTOM_PX = 120;
const TYPING_TIMEOUT_MS = 6000;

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
  const [otherTyping, setOtherTyping] = useState(false);
  const [infoFor, setInfoFor] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const typingTimerRef = useRef(null);
  const highlightTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(highlightTimerRef.current), []);
  useEffect(() => {
    setReplyingTo(null);
    setHighlightedId(null);
  }, [conversationId]);

  const typingNotifier = useMemo(
    () => createTypingNotifier({ send: (typing) => sendTyping(conversationId, typing) }),
    [conversationId, sendTyping]
  );
  useEffect(() => () => typingNotifier.stop(), [typingNotifier]);

  const showOtherTyping = useCallback((typing) => {
    clearTimeout(typingTimerRef.current);
    setOtherTyping(typing);
    if (typing) typingTimerRef.current = setTimeout(() => setOtherTyping(false), TYPING_TIMEOUT_MS);
  }, []);
  useEffect(() => () => clearTimeout(typingTimerRef.current), []);
  useEffect(() => showOtherTyping(false), [connectionEpoch, conversationId, showOtherTyping]);

  const scrollRef = useRef(null);
  const nearBottomRef = useRef(true);
  const restoreScrollRef = useRef(null);
  const loadedIdRef = useRef(null);
  const messagesRef = useRef(messages);
  const olderCursorRef = useRef(olderCursor);
  messagesRef.current = messages;
  olderCursorRef.current = olderCursor;

  const markRead = useCallback(async () => {
    try {
      const res = await api.chat.markRead(conversationId);
      if (res?.data) setConversation(res.data);
    } catch {
      return;
    }
  }, [conversationId]);

  useEffect(() => {
    let active = true;
    const firstLoad = loadedIdRef.current !== conversationId;
    if (firstLoad) {
      setConversation(null);
      setMessages([]);
      setOlderCursor(null);
      setError(null);
      setLoading(true);
      nearBottomRef.current = true;
    }

    Promise.all([
      api.chat.getConversation(conversationId),
      api.chat.listMessages(conversationId, { limit: PAGE_SIZE }),
    ])
      .then(([convRes, msgRes]) => {
        if (!active) return;
        loadedIdRef.current = conversationId;
        setConversation(convRes.data);
        const page = msgRes.data || [];
        const nextCursor = msgRes.pagination?.nextCursor || null;
        if (firstLoad) {
          setMessages(mergeMessages([], page));
          setOlderCursor(nextCursor);
        } else {
          const result = mergeLatestPage(messagesRef.current, page, {
            nextCursor,
            olderCursor: olderCursorRef.current,
          });
          setMessages(result.messages);
          setOlderCursor(result.olderCursor);
        }
        if (convRes.data?.unreadCount > 0) markRead();
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [conversationId, connectionEpoch, markRead]);

  useChatEvent('chat:message', (payload) => {
    if (payload?.conversationId !== conversationId || !payload.message) return;
    setMessages((prev) => mergeMessages(prev, [payload.message]));
    if (payload.message.sender !== meId) {
      showOtherTyping(false);
      markRead();
    }
  });

  useChatEvent('chat:typing', (payload) => {
    if (payload?.conversationId === conversationId) showOtherTyping(Boolean(payload.typing));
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

  async function reactToMessage(message, emoji) {
    const previous = messagesRef.current;
    setMessages((prev) => applyOptimisticReaction(prev, message._id, meId, emoji));
    try {
      const res = await api.chat.react(conversationId, message._id, emoji);
      if (res?.data?.message) {
        setMessages((prev) => mergeMessages(prev, [res.data.message]));
      }
    } catch (err) {
      setMessages(previous);
      pushToast(
        err?.statusCode === 429
          ? 'You are reacting too fast. Wait a moment.'
          : 'Couldn’t update your reaction. Please try again.',
        'danger'
      );
    }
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
    try {
      const res = await api.chat[action](conversationId);
      setConversation(res.data);
      if (action === 'ignore') {
        pushToast('Chat request ignored');
        navigate('/chat?tab=requests');
      } else {
        pushToast('Chat request accepted');
      }
    } catch {
      pushToast('Something went wrong. Please try again.', 'danger');
    } finally {
      setBusy(false);
    }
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
  const canSend = conversation?.status === 'accepted';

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
        {conversation ? (
          <Link to={`/u/${other.username}`} className="flex min-w-0 items-center gap-2.5">
            <HexAvatar name={other.displayName || other.username} src={other.avatarUrl} />
            <span className="truncate text-sm font-bold text-hive-ink hover:underline">
              u/{other.username}
            </span>
          </Link>
        ) : (
          <div className="h-8 w-40 animate-pulse rounded-lg bg-hive-recessed" />
        )}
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
              meId={meId}
              otherUsername={other.username}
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
        {otherTyping && canSend ? `u/${other.username} is typing…` : ''}
      </div>

      <MessageComposer
        disabled={!canSend}
        allowImages
        replyingTo={replyingTo}
        replyAuthorLabel={
          replyingTo
            ? String(replyingTo.sender) === meId
              ? 'yourself'
              : other.username
                ? `u/${other.username}`
                : 'message'
            : ''
        }
        onCancelReply={() => setReplyingTo(null)}
        onSend={(text, picture) => {
          const target = replyingTo;
          setReplyingTo(null);
          deliver(text, newClientId(), picture, target);
        }}
        onTyping={(hasText) => (hasText ? typingNotifier.typed() : typingNotifier.stop())}
        placeholder={
          canSend ? `Message u/${other.username || ''}` : 'You can send messages once accepted'
        }
      />
      {infoFor && (
        <MessageInfoDialog
          conversationId={conversationId}
          message={infoFor}
          onClose={() => setInfoFor(null)}
        />
      )}
    </div>
  );
}
