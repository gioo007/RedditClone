import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/index.js';
import ConversationList from '../components/chat/ConversationList.jsx';
import ConversationView from '../components/chat/ConversationView.jsx';
import MessageComposer from '../components/chat/MessageComposer.jsx';
import NewGroupDialog from '../components/chat/NewGroupDialog.jsx';
import HexAvatar from '../components/HexAvatar.jsx';
import { ChatIcon } from '../components/Icons.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useChat, useChatEvent } from '../context/ChatContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { newClientId } from '../utils/chatMessages.js';

const LIST_PAGE_SIZE = 20;

function belongsTo(tab, conversation) {
  if (tab === 'requests') return conversation.status === 'pending' && !conversation.isRequester;
  return (
    conversation.status === 'accepted' ||
    (conversation.status === 'pending' && conversation.isRequester)
  );
}

function byLatest(a, b) {
  return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
}

function Notice({ title, children }) {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-hive-border bg-hive-surface p-8 text-center shadow-hive">
      <ChatIcon className="mx-auto h-8 w-8 text-hive-honey" />
      <p className="mt-3 text-sm font-bold text-hive-ink">{title}</p>
      <div className="mt-2 text-xs text-hive-muted">{children}</div>
    </div>
  );
}

function NewChat({ username }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useHive();
  const [state, setState] = useState({ status: 'loading', profile: null });
  const [sending, setSending] = useState(false);
  const isSelf = user?.username?.toLowerCase() === username.toLowerCase();

  useEffect(() => {
    let active = true;
    if (isSelf) {
      setState({ status: 'self', profile: null });
      return undefined;
    }
    setState({ status: 'loading', profile: null });
    (async () => {
      try {
        const existing = await api.chat.findWith(username);
        if (active) navigate(`/chat/${existing.data._id}`, { replace: true });
        return;
      } catch (err) {
        if (err?.statusCode !== 404) {
          if (active) setState({ status: 'error', profile: null });
          return;
        }
      }
      try {
        const profile = await api.users.getProfile(username);
        if (active) setState({ status: 'ready', profile: profile.data });
      } catch (err) {
        if (active) {
          setState({ status: err?.statusCode === 404 ? 'missing' : 'error', profile: null });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [username, isSelf, navigate]);

  async function start(text) {
    setSending(true);
    try {
      const res = await api.chat.start({ username, body: text, clientId: newClientId() });
      const { conversation, message } = res.data;
      if (!message) {
        if (conversation.status === 'accepted') {
          await api.chat.send(conversation._id, { body: text, clientId: newClientId() });
        } else if (conversation.isRequester) {
          pushToast(`You already sent u/${username} a chat request.`);
        } else {
          pushToast(`u/${username} already sent you a chat request. Accept it to reply.`);
        }
      }
      navigate(`/chat/${conversation._id}`, { replace: true });
    } catch (err) {
      pushToast(
        err?.statusCode === 429
          ? 'You are starting too many chats. Try again later.'
          : 'Couldn’t send your message. Please try again.',
        'danger'
      );
      setSending(false);
      return false;
    }
    return true;
  }

  if (state.status === 'self') {
    return <CenterNote>You can&apos;t chat with yourself.</CenterNote>;
  }
  if (state.status === 'missing') {
    return <CenterNote>u/{username} doesn&apos;t exist.</CenterNote>;
  }
  if (state.status === 'error') {
    return <CenterNote>Something went wrong. Please try again.</CenterNote>;
  }

  const profile = state.profile;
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
        <HexAvatar name={profile?.displayName || username} src={profile?.avatarUrl} />
        <span className="text-sm font-bold text-hive-ink">u/{profile?.username || username}</span>
      </div>
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-hive-muted">
        {state.status === 'loading'
          ? 'Loading…'
          : `Your first message is sent as a chat request. u/${profile?.username} can accept or ignore it.`}
      </div>
      <MessageComposer
        disabled={state.status !== 'ready' || sending}
        onSend={start}
        placeholder={`Message u/${profile?.username || username}`}
      />
    </div>
  );
}

function CenterNote({ children }) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-6 text-center">
      <p className="text-sm font-bold text-hive-ink">{children}</p>
      <Link to="/chat" className="mt-2 text-xs font-bold text-hive-honey hover:underline">
        Back to chats
      </Link>
    </div>
  );
}

export default function ChatPage() {
  const navigate = useNavigate();
  const { conversationId, username } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { enabled, mocked, connectionEpoch, unread } = useChat();
  const { pushToast } = useHive();
  const tab = searchParams.get('tab') === 'requests' ? 'requests' : 'chats';

  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const listEpochRef = useRef(0);
  const closeNewGroup = useCallback(() => setCreatingGroup(false), []);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    listEpochRef.current += 1;
    setLoading(true);
    setError(null);
    api.chat
      .listConversations({ folder: tab, limit: LIST_PAGE_SIZE })
      .then((res) => {
        if (!active) return;
        setItems(res.data || []);
        setCursor(res.pagination?.nextCursor || null);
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
  }, [enabled, tab, connectionEpoch, reloadKey]);

  useChatEvent('chat:conversation', (payload) => {
    const conversation = payload?.conversation;
    if (!conversation) return;
    setItems((prev) => {
      const rest = prev.filter((c) => c._id !== conversation._id);
      return belongsTo(tab, conversation) ? [conversation, ...rest].sort(byLatest) : rest;
    });
  });

  useChatEvent('chat:conversation-removed', (payload) => {
    setItems((prev) => prev.filter((c) => c._id !== payload?.conversationId));
  });

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const epoch = listEpochRef.current;
    setLoadingMore(true);
    try {
      const res = await api.chat.listConversations({
        folder: tab,
        limit: LIST_PAGE_SIZE,
        cursor,
      });
      if (epoch !== listEpochRef.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((c) => c._id));
        return [...prev, ...(res.data || []).filter((c) => !seen.has(c._id))];
      });
      setCursor(res.pagination?.nextCursor || null);
    } catch {
      if (epoch === listEpochRef.current) pushToast('Couldn’t load more chats', 'danger');
    } finally {
      if (epoch === listEpochRef.current) setLoadingMore(false);
    }
  }, [cursor, loadingMore, tab, pushToast]);

  if (mocked) {
    return (
      <Notice title="Chat needs the live server">
        Chat is turned off while the app runs on mock data (VITE_USE_MOCKS=true).
      </Notice>
    );
  }

  if (!enabled) {
    return (
      <Notice title="Sign in to chat">
        <Link to="/login" className="font-bold text-hive-honey hover:underline">
          Sign in
        </Link>{' '}
        to message other bees.
      </Notice>
    );
  }

  const detailOpen = Boolean(conversationId || username);

  return (
    <div className="grid h-[calc(100dvh-3.5rem-env(safe-area-inset-top,0px))] min-h-0 overflow-hidden bg-hive-surface md:h-[calc(100dvh-6.5rem)] md:min-h-[420px] md:grid-cols-[320px_1fr] md:rounded-2xl md:border md:border-hive-border md:shadow-hive">
      <aside
        className={`min-h-0 border-hive-border md:block md:border-r ${detailOpen ? 'hidden' : 'block'}`}
      >
        <ConversationList
          tab={tab}
          onTabChange={(next) => setSearchParams(next === 'requests' ? { tab: next } : {})}
          items={items}
          activeId={conversationId}
          meId={user?._id ? String(user._id) : ''}
          loading={loading}
          error={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          hasMore={Boolean(cursor)}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          requestsCount={unread.requests}
          onNewGroup={() => setCreatingGroup(true)}
        />
      </aside>

      <section className={`min-h-0 md:block ${detailOpen ? 'block' : 'hidden'}`}>
        {conversationId && (
          <ConversationView key={conversationId} conversationId={conversationId} />
        )}
        {!conversationId && username && <NewChat key={username} username={username} />}
        {!detailOpen && (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <ChatIcon className="h-10 w-10 text-hive-honey" />
            <p className="mt-3 text-sm font-bold text-hive-ink">Your chats</p>
            <p className="mt-1 text-xs text-hive-muted">
              Pick a conversation, create a group, or start a chat from someone&apos;s profile.
            </p>
          </div>
        )}
      </section>

      {creatingGroup && (
        <NewGroupDialog
          onClose={closeNewGroup}
          onCreated={(conversation) => {
            closeNewGroup();
            navigate(`/chat/${conversation._id}`);
          }}
        />
      )}
    </div>
  );
}
