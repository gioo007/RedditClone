import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { socialService } from '../api/socialService.js';
import { useNotificationFeed } from '../hooks/useNotificationFeed.js';
import { mergeSavedPostIds } from '../utils/hiveHelpers.js';
import { createVoteQueueManager } from '../utils/voteQueue.js';
import { useAuth } from './AuthContext.jsx';

function removeLegacySavedPosts() {
  try {
    window.localStorage.removeItem('hivepost_saved_posts_v1');
  } catch {
    return;
  }
}

removeLegacySavedPosts();

const HiveContext = createContext(null);

export function HiveProvider({ children }) {
  const { user, setUser, isAuthenticated, sessionExpiredCount } = useAuth();
  const [communities, setCommunities] = useState([]);
  const [communitiesLoading, setCommunitiesLoading] = useState(true);
  const [communitiesError, setCommunitiesError] = useState(null);
  const [loadedSavedIds, setLoadedSavedIds] = useState([]);
  const [saveChanges, setSaveChanges] = useState({});
  const [toasts, setToasts] = useState([]);

  const postListenersRef = useRef(new Set());
  const communityListenersRef = useRef(new Set());

  const savingRef = useRef(new Set());

  const activeUser = user || null;
  const activeUserId = activeUser?._id || null;
  const activeUserIdRef = useRef(activeUserId);
  const notificationFeed = useNotificationFeed(activeUserId);

  const savedPostIds = useMemo(
    () => mergeSavedPostIds(loadedSavedIds, saveChanges),
    [loadedSavedIds, saveChanges]
  );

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

  const communitiesRequestIdRef = useRef(0);

  const refreshCommunities = useCallback(async () => {
    const requestId = ++communitiesRequestIdRef.current;
    setCommunitiesLoading(true);
    setCommunitiesError(null);
    try {
      const commRes = await socialService.getCommunities({ limit: 50, sort: 'members' });
      if (communitiesRequestIdRef.current !== requestId) return;
      setCommunities(commRes?.data || []);
    } catch (err) {
      if (communitiesRequestIdRef.current !== requestId) return;
      setCommunitiesError(err);
    } finally {
      if (communitiesRequestIdRef.current === requestId) {
        setCommunitiesLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refreshCommunities();
  }, [refreshCommunities, isAuthenticated]);

  useEffect(() => {
    activeUserIdRef.current = activeUserId;
    savingRef.current = new Set();
    voteQueueRef.current?.reset();
    setLoadedSavedIds([]);
    setSaveChanges({});
    if (!activeUserId) return undefined;

    let cancelled = false;
    socialService
      .getSavedPostIds()
      .then((res) => {
        if (!cancelled) setLoadedSavedIds(res?.data || []);
      })
      .catch(() => {
        if (!cancelled) pushToast('Could not load your saved posts', 'danger');
      });
    return () => {
      cancelled = true;
    };
  }, [activeUserId, pushToast]);

  useEffect(
    () =>
      subscribePostEvents((event) => {
        if (event.type !== 'deleted' && event.type !== 'removed') return;
        setSaveChanges((prev) => ({ ...prev, [event.postId]: false }));
      }),
    [subscribePostEvents]
  );

  const voteQueueRef = useRef(null);
  if (!voteQueueRef.current) {
    voteQueueRef.current = createVoteQueueManager({
      sendVote: async (postId, value) => {
        const res = await socialService.votePost(postId, value);
        return res.data;
      },
      onOptimistic: ({ targetId, userVote, score }) => {
        emitPostEvent({
          type: 'patched',
          postId: targetId,
          patch: {
            userVote,
            ...(typeof score === 'number' ? { score } : {}),
          },
        });
      },
      onConfirmed: ({ targetId, data, voteDelta, optimisticVote, optimisticScore, meta }) => {
        emitPostEvent({
          type: 'patched',
          postId: targetId,
          patch: {
            score: optimisticScore,
            ...(typeof data?.upvoteCount === 'number' ? { upvoteCount: data.upvoteCount } : {}),
            ...(typeof data?.downvoteCount === 'number'
              ? { downvoteCount: data.downvoteCount }
              : {}),
            userVote: optimisticVote,
          },
        });
        if (
          voteDelta !== 0 &&
          meta?.authorId &&
          activeUserIdRef.current &&
          String(meta.authorId) === String(activeUserIdRef.current)
        ) {
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  karma: {
                    post: (prev.karma?.post || 0) + voteDelta,
                    comment: prev.karma?.comment || 0,
                  },
                }
              : prev
          );
        }
      },
      onError: ({ targetId, err, confirmedVote, confirmedScore }) => {
        emitPostEvent({
          type: 'patched',
          postId: targetId,
          patch: {
            userVote: confirmedVote,
            ...(typeof confirmedScore === 'number' ? { score: confirmedScore } : {}),
          },
        });
        pushToast(err?.message || 'Could not update vote', 'danger');
      },
    });
  }

  const votePost = useCallback(
    async (postId, requestedValue, currentVote = 0, currentScore = null, authorId = null) => {
      if (!isAuthenticated) {
        pushToast('Sign in to vote on posts', 'danger');
        return null;
      }

      await voteQueueRef.current.submit({
        targetId: postId,
        requestedValue,
        currentVote,
        currentScore,
        meta: authorId ? { authorId } : null,
      });
      return null;
    },
    [isAuthenticated, pushToast]
  );

  const toggleSavePost = useCallback(
    async (postId) => {
      if (!isAuthenticated) {
        pushToast('Sign in to save posts', 'danger');
        return;
      }
      const saving = savingRef.current;
      if (saving.has(postId)) return;
      saving.add(postId);

      const wasSaved = savedPostIds.includes(postId);
      setSaveChanges((prev) => ({ ...prev, [postId]: !wasSaved }));
      try {
        await (wasSaved ? socialService.unsavePost(postId) : socialService.savePost(postId));
        if (activeUserIdRef.current === activeUserId) {
          pushToast(wasSaved ? 'Removed from saved posts' : 'Saved to your comb');
        }
      } catch (err) {
        if (activeUserIdRef.current === activeUserId) {
          setSaveChanges((prev) => ({ ...prev, [postId]: wasSaved }));
          pushToast(err.message || 'Could not update saved posts', 'danger');
        }
      } finally {
        saving.delete(postId);
      }
    },
    [isAuthenticated, activeUserId, savedPostIds, pushToast]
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
    [isAuthenticated, emitPostEvent]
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

  const applyProfile = useCallback(
    (updated) => {
      setUser((prev) => ({ ...prev, ...updated }));
      emitPostEvent({
        type: 'authorUpdated',
        username: updated.username,
        displayName: updated.displayName,
        avatarUrl: updated.avatarUrl,
      });
    },
    [setUser, emitPostEvent]
  );

  const updateProfilePhoto = useCallback(
    async (kind, picture) => {
      const res = picture
        ? await socialService.setProfilePhoto(kind, picture.data)
        : await socialService.removeProfilePhoto(kind);
      applyProfile(res.data);
      const label = kind === 'banner' ? 'Background' : 'Profile photo';
      pushToast(`${label} ${picture ? 'updated' : 'removed'}`);
    },
    [applyProfile, pushToast]
  );

  const updateCurrentProfile = useCallback(
    async (payload) => {
      if (!isAuthenticated) {
        pushToast('Sign in to update your profile', 'danger');
        throw new Error('Sign in to update your profile');
      }
      const res = await socialService.updateMe(payload);
      applyProfile(res.data);
      pushToast('Profile updated');
      return res.data;
    },
    [isAuthenticated, applyProfile, pushToast]
  );

  const updateNotificationPref = useCallback(
    async (key, value) => {
      const apply = (next) =>
        setUser((prev) =>
          prev ? { ...prev, notificationPrefs: { ...prev.notificationPrefs, [key]: next } } : prev
        );
      apply(value);
      try {
        await socialService.updateMe({ notificationPrefs: { [key]: value } });
      } catch (err) {
        if (activeUserIdRef.current !== activeUserId) return;
        apply(!value);
        pushToast(err.message || 'Could not save notification settings', 'danger');
      }
    },
    [activeUserId, setUser, pushToast]
  );

  const value = useMemo(
    () => ({
      communities,
      communitiesLoading,
      communitiesError,
      savedPostIds,
      saveChanges,
      ...notificationFeed,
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
      updateProfilePhoto,
      updateNotificationPref,
      pushToast,
      dismissToast,
    }),
    [
      communities,
      communitiesLoading,
      communitiesError,
      savedPostIds,
      saveChanges,
      notificationFeed,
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
      updateProfilePhoto,
      updateNotificationPref,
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
