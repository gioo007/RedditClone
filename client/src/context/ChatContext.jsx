import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { attachTokenRefresh, createChatSocket, socketUrlFrom } from '../api/chatSocket.js';
import { API_BASE_URL, USE_MOCKS, getAccessToken, refreshAccessToken } from '../api/httpClient.js';
import api from '../api/index.js';
import { useAuth } from './AuthContext.jsx';

const ChatContext = createContext(null);
const EMPTY_UNREAD = { chats: 0, requests: 0 };

/**
 * Owns the one chat socket for the logged-in user and the navbar badge numbers.
 * Screens use `subscribe(event, handler)` for live events and refetch when
 * `connectionEpoch` changes, so nothing is missed while the socket was down.
 */
export function ChatProvider({ children }) {
  const { token } = useAuth();
  const isLoggedIn = Boolean(token);
  const enabled = isLoggedIn && !USE_MOCKS;

  const [connected, setConnected] = useState(false);
  const [connectionEpoch, setConnectionEpoch] = useState(0);
  const [unread, setUnread] = useState(EMPTY_UNREAD);
  const socketRef = useRef(null);
  const listenersRef = useRef(new Map());
  const retryRef = useRef(null);

  const refreshUnread = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await api.chat.unread();
      if (res?.data) setUnread(res.data);
    } catch {
      // The badge is best-effort; the next event or reconnect refreshes it.
    }
  }, [enabled]);

  const subscribe = useCallback((event, handler) => {
    const listeners = listenersRef.current;
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    socketRef.current?.on(event, handler);
    return () => {
      listeners.get(event)?.delete(handler);
      socketRef.current?.off(event, handler);
    };
  }, []);

  // The one thing the client sends over the socket; dropped while disconnected.
  const sendTyping = useCallback((conversationId, typing) => {
    const socket = socketRef.current;
    if (socket?.connected) socket.emit('chat:typing', { conversationId, typing });
  }, []);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      setUnread(EMPTY_UNREAD);
      return undefined;
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
    const socket = createChatSocket({
      getToken: getAccessToken,
      url: socketUrlFrom(API_BASE_URL, origin),
    });
    socketRef.current = socket;

    // Attach listeners registered before the socket existed.
    for (const [event, handlers] of listenersRef.current.entries()) {
      for (const handler of handlers) socket.on(event, handler);
    }

    socket.on('connect', () => {
      setConnected(true);
      setConnectionEpoch((n) => n + 1);
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    retryRef.current = attachTokenRefresh(socket, { refresh: refreshAccessToken }).retry;
    socket.on('chat:unread', (data) => {
      if (data) setUnread(data);
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      retryRef.current = null;
    };
  }, [enabled]);

  // A new access token (from any refreshed request) brings back a socket that gave up.
  useEffect(() => {
    if (token) retryRef.current?.();
  }, [token]);

  useEffect(() => {
    refreshUnread();
  }, [refreshUnread, connectionEpoch]);

  const value = useMemo(
    () => ({
      enabled,
      mocked: USE_MOCKS,
      connected,
      connectionEpoch,
      unread,
      refreshUnread,
      subscribe,
      sendTyping,
    }),
    [enabled, connected, connectionEpoch, unread, refreshUnread, subscribe, sendTyping]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside a ChatProvider');
  return ctx;
}

/**
 * Listen to one chat socket event while the component is mounted.
 */
export function useChatEvent(event, handler) {
  const { subscribe } = useChat();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => subscribe(event, (payload) => handlerRef.current(payload)), [event, subscribe]);
}
