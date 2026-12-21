import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api/index.js';
import { useChat, useChatEvent } from '../context/ChatContext.jsx';
import { addNotification, applyRead, mergeOlder } from '../utils/notifications.js';

const PAGE_SIZE = 20;
const EMPTY = { items: [], unreadCount: 0, nextCursor: null };

export function useNotificationFeed(userId) {
  const { connectionEpoch } = useChat();
  const [feed, setFeed] = useState(EMPTY);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const requestRef = useRef(0);
  const loadingRef = useRef(false);
  const loadingOlderRef = useRef(false);

  const load = useCallback(async () => {
    if (!userId) return;
    requestRef.current += 1;
    const request = requestRef.current;
    loadingRef.current = true;
    try {
      const res = await api.notifications.list({ limit: PAGE_SIZE });
      if (request !== requestRef.current) return;
      setFeed({
        items: res?.data || [],
        unreadCount: res?.unreadCount || 0,
        nextCursor: res?.pagination?.nextCursor || null,
      });
    } catch {
      return;
    } finally {
      if (request === requestRef.current) loadingRef.current = false;
    }
  }, [userId]);

  useEffect(() => {
    requestRef.current += 1;
    loadingRef.current = false;
    loadingOlderRef.current = false;
    setLoadingOlder(false);
    setFeed(EMPTY);
  }, [userId]);

  useEffect(() => {
    load();
  }, [load, connectionEpoch]);

  const applyEvent = (update) => {
    setFeed(update);
    if (loadingRef.current) load();
  };
  useChatEvent('notification:new', (event) => applyEvent((prev) => addNotification(prev, event)));
  useChatEvent('notification:read', (event) => applyEvent((prev) => applyRead(prev, event)));
  useChatEvent('notification:refresh', () => load());

  const markNotificationRead = useCallback(
    async (id) => {
      setFeed((prev) => {
        const unread = prev.items.some((item) => item._id === id && !item.read);
        const unreadCount = Math.max(0, prev.unreadCount - (unread ? 1 : 0));
        return applyRead(prev, { id, unreadCount });
      });
      try {
        await api.notifications.markRead(id);
      } catch {
        load();
      }
    },
    [load]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setFeed((prev) => applyRead(prev, { id: null, unreadCount: 0 }));
    try {
      await api.notifications.markAllRead();
    } catch {
      load();
    }
  }, [load]);

  const { nextCursor } = feed;
  const loadOlderNotifications = useCallback(async () => {
    if (!nextCursor || loadingOlderRef.current) return;
    const request = requestRef.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const res = await api.notifications.list({ limit: PAGE_SIZE, cursor: nextCursor });
      if (request !== requestRef.current) return;
      setFeed((prev) => mergeOlder(prev, res));
    } catch {
      return;
    } finally {
      if (request === requestRef.current) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, [nextCursor]);

  return useMemo(
    () => ({
      notifications: feed.items,
      unreadCount: feed.unreadCount,
      hasOlderNotifications: Boolean(feed.nextCursor),
      loadingOlderNotifications: loadingOlder,
      loadOlderNotifications,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [feed, loadingOlder, loadOlderNotifications, markNotificationRead, markAllNotificationsRead]
  );
}
