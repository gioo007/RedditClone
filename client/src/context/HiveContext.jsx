import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { USE_MOCKS } from '../api/index.js';
import { MOCK_NOTIFICATIONS } from '../api/mockData.js';
import { socialService } from '../api/socialService.js';
import { useAuth } from './AuthContext.jsx';

const SAVED_KEY = 'hivepost_saved_posts_v1';

function readSavedIds() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

const HiveContext = createContext(null);

export function HiveProvider({ children }) {
  const { user, setUser, isAuthenticated, sessionExpiredCount } = useAuth();
  const [communities, setCommunities] = useState([]);
  const [communitiesLoading, setCommunitiesLoading] = useState(true);
  const [communitiesError, setCommunitiesError] = useState(null);
  const [savedPostIds, setSavedPostIds] = useState(readSavedIds);
  const [notifications, setNotifications] = useState(() => (USE_MOCKS ? MOCK_NOTIFICATIONS : []));
  const [toasts, setToasts] = useState([]);

  const postListenersRef = useRef(new Set());
  const communityListenersRef = useRef(new Set());

  const activeUser = user || null;

  const pushToast = useCallback((message, tone = 'honey') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    if (sessionExpiredCount > 0) {
      pushToast('Session expired — please sign in again', 'danger');
    }
  }, [sessionExpiredCount, pushToast]);

  const subscribePostEvents = useCallback((listener) => {
    postListenersRef.current.add(listener);
    return () => {
      postListenersRef.current.delete(listener);
    };
  }, []);

  const emitPostEvent = useCallback((event) => {
    postListenersRef.current.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Isolate listener failures
      }
    });
  }, []);

  const subscribeCommunityEvents = useCallback((listener) => {
    communityListenersRef.current.add(listener);
    return () => {
      communityListenersRef.current.delete(listener);
    };
  }, []);

  const emitCommunityEvent = useCallback((event) => {
    communityListenersRef.current.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Isolate listener failures
      }
    });
  }, []);

  const refreshCommunities = useCallback(async () => {
    setCommunitiesLoading(true);
    setCommunitiesError(null);
    try {
      const commRes = await socialService.getCommunities({ limit: 50, sort: 'members' });
      setCommunities(commRes?.data || []);
    } catch (err) {
      setCommunitiesError(err);
    } finally {
      setCommunitiesLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCommunities();
  }, [refreshCommunities, isAuthenticated]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(savedPostIds));
    } catch {
      // ignore storage errors
    }
  }, [savedPostIds]);

  const votePost = useCallback(
    async (postId, requestedValue, currentVote = 0) => {
      if (!isAuthenticated) {
        pushToast('Sign in to vote on posts', 'danger');
        return null;
      }

      const nextValue = currentVote === requestedValue ? 0 : requestedValue;

      try {
        const res = await socialService.votePost(postId, nextValue);
        const updated = res.data;
        emitPostEvent({
          type: 'patched',
          postId,
          patch: {
            score: updated.score,
            upvoteCount: updated.upvoteCount,
            downvoteCount: updated.downvoteCount,
            userVote: updated.userVote,
          },
        });
        return updated;
      } catch (err) {
        pushToast(err.message || 'Could not update vote', 'danger');
        return null;
      }
    },
    [isAuthenticated, emitPostEvent, pushToast]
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
      if (!isAuthenticated) {
        pushToast('Sign in to publish a post', 'danger');
        throw new Error('Sign in to publish a post');
      }
      const res = await socialService.createPost(communityName, payload);
      const created = res.data;
      setCommunities((prev) =>
        prev.map((c) =>
          c.name.toLowerCase() === communityName.toLowerCase()
            ? { ...c, postCount: (c.postCount || 0) + 1 }
            : c
        )
      );
      emitPostEvent({ type: 'created', post: created });
      pushToast(`Published to h/${communityName}`);
      return created;
    },
    [isAuthenticated, emitPostEvent, pushToast]
  );

  const updatePost = useCallback(
    async (postId, payload) => {
      if (!isAuthenticated) {
        pushToast('Sign in to edit posts', 'danger');
        throw new Error('Sign in to edit posts');
      }
      const res = await socialService.updatePost(postId, payload);
      const updated = res.data;
      emitPostEvent({ type: 'replaced', postId, post: updated });
      pushToast('Post updated');
      return updated;
    },
    [isAuthenticated, emitPostEvent, pushToast]
  );

  const deletePost = useCallback(
    async (postId) => {
      if (!isAuthenticated) {
        pushToast('Sign in to delete posts', 'danger');
        return false;
      }
      try {
        await socialService.deletePost(postId);
        emitPostEvent({ type: 'deleted', postId });
        pushToast('Post deleted');
        return true;
      } catch (err) {
        pushToast(err.message || 'Could not delete post', 'danger');
        return false;
      }
    },
    [isAuthenticated, emitPostEvent, pushToast]
  );

  const moderatorRemovePost = useCallback(
    async (postId, reason) => {
      if (!isAuthenticated) {
        pushToast('Sign in to moderate posts', 'danger');
        throw new Error('Sign in to moderate posts');
      }
      const res = await socialService.moderatorRemovePost(postId, reason);
      const removed = res.data;
      emitPostEvent({ type: 'removed', postId, post: removed });
      pushToast('Post removed by moderator');
      return removed;
    },
    [isAuthenticated, emitPostEvent, pushToast]
  );

  const summarizePost = useCallback(
    async (postId) => {
      if (!isAuthenticated) {
        pushToast('Sign in to generate AI summaries', 'danger');
        throw new Error('Sign in to generate AI summaries');
      }
      const res = await socialService.summarizePost(postId);
      const summaryData = res.data;
      emitPostEvent({
        type: 'patched',
        postId,
        patch: {
          aiSummary: {
            text: summaryData.summary,
            model: summaryData.model,
            generatedAt: summaryData.generatedAt,
          },
        },
      });
      return summaryData;
    },
    [isAuthenticated, emitPostEvent, pushToast]
  );

  const incrementPostComments = useCallback(
    (postId, delta = 1) => {
      emitPostEvent({ type: 'commentDelta', postId, delta });
    },
    [emitPostEvent]
  );

  const toggleJoinCommunity = useCallback(
    async (communityName, currentIsMember) => {
      if (!isAuthenticated) {
        pushToast('Sign in to join communities', 'danger');
        return null;
      }

      const existing = communities.find(
        (c) => c.name.toLowerCase() === communityName.toLowerCase()
      );
      const wasMember =
        typeof currentIsMember === 'boolean' ? currentIsMember : Boolean(existing?.isMember);

      try {
        const res = wasMember
          ? await socialService.leaveCommunity(communityName)
          : await socialService.joinCommunity(communityName);
        const updated = res.data;
        const patch = {
          isMember: updated.isMember,
          memberCount: updated.memberCount,
        };
        setCommunities((prev) =>
          prev.map((c) =>
            c.name.toLowerCase() === communityName.toLowerCase() ? { ...c, ...patch } : c
          )
        );
        emitCommunityEvent({ type: 'patched', communityName, patch });
        pushToast(
          updated.isMember
            ? `Joined h/${updated.communityName || communityName}`
            : `Left h/${updated.communityName || communityName}`
        );
        return updated;
      } catch (err) {
        pushToast(err.message || 'Could not update membership', 'danger');
        return null;
      }
    },
    [isAuthenticated, communities, emitCommunityEvent, pushToast]
  );

  const createCommunity = useCallback(
    async (payload) => {
      if (!isAuthenticated) {
        pushToast('Sign in to create a hive', 'danger');
        throw new Error('Sign in to create a hive');
      }
      const res = await socialService.createCommunity(payload);
      const created = res.data;
      setCommunities((prev) => [created, ...prev]);
      emitCommunityEvent({ type: 'created', community: created });
      pushToast(`Created hive h/${created.name}`);
      return created;
    },
    [isAuthenticated, emitCommunityEvent, pushToast]
  );

  const updateCommunity = useCallback(
    async (communityName, payload) => {
      if (!isAuthenticated) {
        pushToast('Sign in to update community settings', 'danger');
        throw new Error('Sign in to update community settings');
      }
      const res = await socialService.updateCommunity(communityName, payload);
      const updated = res.data;
      setCommunities((prev) => {
        const exists = prev.some((c) => c.name.toLowerCase() === communityName.toLowerCase());
        if (!exists) return [updated, ...prev];
        return prev.map((c) =>
          c.name.toLowerCase() === communityName.toLowerCase() ? { ...c, ...updated } : c
        );
      });
      emitCommunityEvent({ type: 'replaced', communityName, community: updated });
      pushToast(`Updated h/${updated.name} settings`);
      return updated;
    },
    [isAuthenticated, emitCommunityEvent, pushToast]
  );

  const updateCurrentProfile = useCallback(
    async (payload) => {
      if (!isAuthenticated) {
        pushToast('Sign in to update your profile', 'danger');
        throw new Error('Sign in to update your profile');
      }
      const res = await socialService.updateMe(payload);
      const updated = res.data;
      setUser((prev) => ({ ...prev, ...updated }));
      emitPostEvent({
        type: 'authorUpdated',
        username: updated.username,
        displayName: updated.displayName,
        avatarUrl: updated.avatarUrl,
      });
      pushToast('Profile updated');
      return updated;
    },
    [isAuthenticated, setUser, emitPostEvent, pushToast]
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
      communities,
      communitiesLoading,
      communitiesError,
      savedPostIds,
      notifications,
      unreadCount,
      toasts,
      activeUser,
      isAuthenticated,
      refreshCommunities,
      subscribePostEvents,
      subscribeCommunityEvents,
      votePost,
      toggleSavePost,
      createPost,
      updatePost,
      deletePost,
      moderatorRemovePost,
      summarizePost,
      incrementPostComments,
      toggleJoinCommunity,
      createCommunity,
      updateCommunity,
      updateCurrentProfile,
      markAllNotificationsRead,
      markNotificationRead,
      pushToast,
      dismissToast,
    }),
    [
      communities,
      communitiesLoading,
      communitiesError,
      savedPostIds,
      notifications,
      unreadCount,
      toasts,
      activeUser,
      isAuthenticated,
      refreshCommunities,
      subscribePostEvents,
      subscribeCommunityEvents,
      votePost,
      toggleSavePost,
      createPost,
      updatePost,
      deletePost,
      moderatorRemovePost,
      summarizePost,
      incrementPostComments,
      toggleJoinCommunity,
      createCommunity,
      updateCommunity,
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
