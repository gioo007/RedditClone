import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MOCK_NOTIFICATIONS, MOCK_USERS } from '../api/mockData.js';
import { socialService } from '../api/socialService.js';
import { useAuth } from './AuthContext.jsx';

const SAVED_KEY = 'hivepost_saved_posts_v1';

function readSavedIds() {
  if (typeof window === 'undefined') return ['65f1a2b3c4d5e6f7a8b9c203'];
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    return raw ? JSON.parse(raw) : ['65f1a2b3c4d5e6f7a8b9c203'];
  } catch {
    return ['65f1a2b3c4d5e6f7a8b9c203'];
  }
}

const HiveContext = createContext(null);

export function HiveProvider({ children }) {
  const { user, setUser, isAuthenticated } = useAuth();
  const [posts, setPosts] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savedPostIds, setSavedPostIds] = useState(readSavedIds);
  const [notifications, setNotifications] = useState(MOCK_NOTIFICATIONS);
  const [toasts, setToasts] = useState([]);
  const [demoProfile, setDemoProfile] = useState(MOCK_USERS[0]);

  const activeUser = user || demoProfile;

  const pushToast = useCallback((message, tone = 'honey') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [feedRes, commRes] = await Promise.all([
        socialService.getFeed({ limit: 50, sort: 'new' }),
        socialService.getCommunities({ limit: 50 }),
      ]);
      setPosts(feedRes?.data || []);
      setCommunities(commRes?.data || []);
    } catch {
      // Keep existing state on error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(savedPostIds));
    } catch {
      // ignore storage errors
    }
  }, [savedPostIds]);

  const votePost = useCallback(
    async (postId, requestedValue) => {
      const target = posts.find((p) => p._id === postId);
      const nextValue = target && target.userVote === requestedValue ? 0 : requestedValue;

      try {
        const res = await socialService.votePost(postId, nextValue);
        const updated = res.data;
        setPosts((prev) =>
          prev.map((post) =>
            post._id === postId
              ? {
                  ...post,
                  score: updated.score,
                  upvoteCount: updated.upvoteCount,
                  downvoteCount: updated.downvoteCount,
                  userVote: updated.userVote,
                }
              : post
          )
        );
        return updated;
      } catch (err) {
        pushToast(err.message || 'Could not update vote', 'danger');
        return null;
      }
    },
    [posts, pushToast]
  );

  const toggleSavePost = useCallback(
    (postId) => {
      setSavedPostIds((prev) => {
        const exists = prev.includes(postId);
        pushToast(exists ? 'Removed from saved posts' : 'Saved to your comb');
        return exists ? prev.filter((id) => id !== postId) : [postId, ...prev];
      });
    },
    [pushToast]
  );

  const createPost = useCallback(
    async (communityName, payload) => {
      const res = await socialService.createPost(communityName, payload);
      const created = res.data;
      setPosts((prev) => [created, ...prev]);
      setCommunities((prev) =>
        prev.map((c) =>
          c.name.toLowerCase() === communityName.toLowerCase()
            ? { ...c, postCount: (c.postCount || 0) + 1 }
            : c
        )
      );
      pushToast(`Published to h/${communityName}`);
      return created;
    },
    [pushToast]
  );

  const deletePost = useCallback(
    async (postId) => {
      await socialService.deletePost(postId);
      setPosts((prev) => prev.filter((p) => p._id !== postId));
      pushToast('Post deleted');
    },
    [pushToast]
  );

  const summarizePost = useCallback(async (postId) => {
    const res = await socialService.summarizePost(postId);
    const summaryData = res.data;
    setPosts((prev) =>
      prev.map((p) =>
        p._id === postId
          ? {
              ...p,
              aiSummary: {
                text: summaryData.summary,
                model: summaryData.model,
                generatedAt: summaryData.generatedAt,
              },
            }
          : p
      )
    );
    return summaryData;
  }, []);

  const incrementPostComments = useCallback((postId, delta = 1) => {
    setPosts((prev) =>
      prev.map((p) =>
        p._id === postId ? { ...p, commentCount: Math.max(0, (p.commentCount || 0) + delta) } : p
      )
    );
  }, []);

  const toggleJoinCommunity = useCallback(
    async (communityName) => {
      const existing = communities.find(
        (c) => c.name.toLowerCase() === communityName.toLowerCase()
      );
      if (!existing) return null;
      const res = existing.isMember
        ? await socialService.leaveCommunity(communityName)
        : await socialService.joinCommunity(communityName);
      const updated = res.data;
      setCommunities((prev) =>
        prev.map((c) => (c.name.toLowerCase() === communityName.toLowerCase() ? updated : c))
      );
      pushToast(updated.isMember ? `Joined h/${updated.name}` : `Left h/${updated.name}`);
      return updated;
    },
    [communities, pushToast]
  );

  const createCommunity = useCallback(
    async (payload) => {
      const res = await socialService.createCommunity(payload);
      const created = res.data;
      setCommunities((prev) => [created, ...prev]);
      pushToast(`Created hive h/${created.name}`);
      return created;
    },
    [pushToast]
  );

  const updateCurrentProfile = useCallback(
    async (payload) => {
      const res = await socialService.updateMe(payload);
      const updated = res.data;
      if (isAuthenticated && user) {
        setUser((prev) => ({ ...prev, ...updated }));
      } else {
        setDemoProfile((prev) => ({ ...prev, ...updated }));
      }
      setPosts((prev) =>
        prev.map((post) =>
          post.author.username === updated.username
            ? {
                ...post,
                author: {
                  ...post.author,
                  displayName: updated.displayName,
                  avatarUrl: updated.avatarUrl,
                },
              }
            : post
        )
      );
      pushToast('Profile updated');
      return updated;
    },
    [isAuthenticated, user, setUser, pushToast]
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const markNotificationRead = useCallback((id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const value = useMemo(
    () => ({
      posts,
      communities,
      loading,
      savedPostIds,
      notifications,
      unreadCount,
      toasts,
      activeUser,
      isAuthenticated,
      refreshAll,
      votePost,
      toggleSavePost,
      createPost,
      deletePost,
      summarizePost,
      incrementPostComments,
      toggleJoinCommunity,
      createCommunity,
      updateCurrentProfile,
      markAllNotificationsRead,
      markNotificationRead,
      pushToast,
      dismissToast,
    }),
    [
      posts,
      communities,
      loading,
      savedPostIds,
      notifications,
      unreadCount,
      toasts,
      activeUser,
      isAuthenticated,
      refreshAll,
      votePost,
      toggleSavePost,
      createPost,
      deletePost,
      summarizePost,
      incrementPostComments,
      toggleJoinCommunity,
      createCommunity,
      updateCurrentProfile,
      markAllNotificationsRead,
      markNotificationRead,
      pushToast,
      dismissToast,
    ]
  );

  return <HiveContext.Provider value={value}>{children}</HiveContext.Provider>;
}

export function useHive() {
  const ctx = useContext(HiveContext);
  if (!ctx) throw new Error('useHive must be used within HiveProvider');
  return ctx;
}
