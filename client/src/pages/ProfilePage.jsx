import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import HexAvatar from '../components/HexAvatar.jsx';
import {
  AlertCircleIcon,
  CameraIcon,
  ChatIcon,
  ClockIcon,
  CommentIcon,
  SettingsIcon,
  TrophyIcon,
} from '../components/Icons.jsx';
import ImageDropOverlay from '../components/ImageDropOverlay.jsx';
import ImageFileButton from '../components/ImageFileButton.jsx';
import InfiniteScrollFooter from '../components/InfiniteScrollFooter.jsx';
import Markdown from '../components/Markdown.jsx';
import PastedPhotoDialog from '../components/PastedPhotoDialog.jsx';
import PhotoStatus from '../components/PhotoStatus.jsx';
import PostCard from '../components/PostCard.jsx';
import ProfileBanner from '../components/ProfileBanner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useChat } from '../context/ChatContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { useCursorPagination } from '../hooks/useCursorPagination.js';
import { useProfilePhotos } from '../hooks/useProfilePhotos.js';
import { useSavedPosts } from '../hooks/useSavedPosts.js';
import { formatCompact, formatJoinDate, formatTimeAgo } from '../utils/formatters.js';
import { applyPostMutationToList } from '../utils/hiveHelpers.js';

const CAMERA_CLASS =
  'absolute flex items-center justify-center rounded-full border border-hive-border bg-hive-surface text-hive-ink shadow-hive transition active:scale-95 hover:border-hive-honey hover:text-hive-honey disabled:opacity-50';

export default function ProfilePage() {
  const { username } = useParams();
  const { isLoading: authLoading } = useAuth();
  const { activeUser, isAuthenticated, savedPostIds, subscribePostEvents } = useHive();
  const { prefs } = usePreferences();
  const { enabled: chatEnabled } = useChat();

  const targetUsername = username || activeUser?.username || '';
  const isOwnProfile = Boolean(
    activeUser?.username &&
    targetUsername &&
    activeUser.username.toLowerCase() === targetUsername.toLowerCase()
  );

  const photos = useProfilePhotos({ enabled: isOwnProfile });
  const [profile, setProfile] = useState(isOwnProfile ? activeUser : null);
  const [profileLoading, setProfileLoading] = useState(Boolean(targetUsername));
  const [profileError, setProfileError] = useState(null);
  const [tab, setTab] = useState('posts');
  const [postSort, setPostSort] = useState('new');
  const saved = useSavedPosts({ enabled: isOwnProfile && tab === 'saved' });
  const activeUserRef = useRef(activeUser);
  const profileRequestIdRef = useRef(0);
  activeUserRef.current = activeUser;

  useEffect(() => {
    setTab('posts');
  }, [targetUsername]);

  useEffect(() => {
    if (!isOwnProfile && tab === 'saved') {
      setTab('posts');
    }
  }, [isOwnProfile, tab]);

  const loadProfile = useCallback(async () => {
    const requestId = ++profileRequestIdRef.current;
    if (!targetUsername) {
      setProfile(null);
      setProfileLoading(false);
      setProfileError(null);
      return;
    }

    setProfileLoading(true);
    setProfileError(null);
    try {
      const res = await socialService.getUserProfile(targetUsername);
      if (profileRequestIdRef.current !== requestId) return;
      setProfile(res?.data || (isOwnProfile ? activeUserRef.current : null));
    } catch (err) {
      if (profileRequestIdRef.current !== requestId) return;
      if (isOwnProfile && activeUserRef.current && err?.statusCode === 404) {
        setProfile(activeUserRef.current);
      } else {
        setProfile(null);
        setProfileError(err);
      }
    } finally {
      if (profileRequestIdRef.current === requestId) {
        setProfileLoading(false);
      }
    }
  }, [targetUsername, isOwnProfile]);

  useEffect(() => {
    loadProfile();
    return () => {
      profileRequestIdRef.current += 1;
    };
  }, [loadProfile]);

  useEffect(() => {
    if (isOwnProfile && activeUser) {
      setProfile((prev) => (prev ? { ...prev, ...activeUser } : activeUser));
    }
  }, [isOwnProfile, activeUser]);

  const userPostsFetcher = useCallback(
    ({ cursor, limit }) =>
      socialService.getUserPosts(targetUsername, {
        sort: postSort,
        limit,
        ...(cursor ? { cursor } : {}),
      }),
    [targetUsername, postSort]
  );

  const {
    items: userPosts,
    setItems: setUserPosts,
    loading: postsLoading,
    loadingMore: postsLoadingMore,
    error: postsError,
    loadMoreError: postsLoadMoreError,
    hasMore: postsHasMore,
    loadMore: loadMorePosts,
    reload: reloadPosts,
  } = useCursorPagination({
    fetcher: userPostsFetcher,
    deps: [targetUsername, postSort, isAuthenticated],
    enabled: !authLoading && Boolean(profile && targetUsername),
    limit: 20,
  });

  const userCommentsFetcher = useCallback(
    ({ cursor, limit }) =>
      socialService.getUserComments(targetUsername, {
        limit,
        ...(cursor ? { cursor } : {}),
      }),
    [targetUsername]
  );

  const {
    items: userComments,
    loading: commentsLoading,
    loadingMore: commentsLoadingMore,
    error: commentsError,
    loadMoreError: commentsLoadMoreError,
    hasMore: commentsHasMore,
    loadMore: loadMoreComments,
    reload: reloadComments,
  } = useCursorPagination({
    fetcher: userCommentsFetcher,
    deps: [targetUsername, isAuthenticated],
    enabled: !authLoading && Boolean(profile && targetUsername),
    limit: 20,
  });

  useEffect(() => {
    return subscribePostEvents((event) => {
      setUserPosts((prev) => applyPostMutationToList(prev, event));
    });
  }, [subscribePostEvents, setUserPosts]);

  if (authLoading && !targetUsername) {
    return (
      <main className="mx-auto max-w-4xl">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-28 rounded-xl bg-hive-recessed" />
          <div className="mt-4 h-6 w-48 rounded bg-hive-recessed" />
          <div className="mt-2 h-4 w-72 rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (!targetUsername) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">Sign in to view your profile</h1>
          <p className="mt-1 text-sm text-hive-muted">
            Track your posts, comments, saved threads, and nectar across HivePost.
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Link
              to="/login"
              className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
            >
              Sign In
            </Link>
            <Link
              to="/signup"
              className="rounded-full border border-hive-border px-5 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
            >
              Create Account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (profileLoading && !profile) {
    return (
      <main className="mx-auto max-w-4xl">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-28 rounded-xl bg-hive-recessed" />
          <div className="mt-4 h-6 w-48 rounded bg-hive-recessed" />
          <div className="mt-2 h-4 w-72 rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (profileError && profileError.statusCode !== 404) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-red-200 bg-hive-surface p-10 text-center shadow-hive dark:border-red-900/50">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircleIcon className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-lg font-extrabold text-hive-ink">
            Unable to load u/{targetUsername}
          </h1>
          <p className="mt-1 text-sm text-hive-muted">
            {profileError.message || 'Check your connection or API server and try again.'}
          </p>
          <button
            type="button"
            onClick={loadProfile}
            className="mt-5 rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">
            Member u/{targetUsername} not found
          </h1>
          <p className="mt-1 text-sm text-hive-muted">
            Double-check the handle or search HivePost for other members.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
          >
            Return to Feed
          </Link>
        </div>
      </main>
    );
  }

  const postNectar = profile.karma?.post || 0;
  const commentNectar = profile.karma?.comment || 0;
  const showNectar = !isOwnProfile || prefs.privacy.showNectarOnProfile;

  const tabs = [
    { id: 'posts', label: `Posts (${userPosts.length}${postsHasMore ? '+' : ''})` },
    { id: 'comments', label: `Comments (${userComments.length}${commentsHasMore ? '+' : ''})` },
    ...(isOwnProfile ? [{ id: 'saved', label: `Saved (${savedPostIds.length})` }] : []),
  ];

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      {/* Profile Header Card */}
      <section className="overflow-hidden rounded-2xl border border-hive-border bg-hive-surface shadow-hive">
        <ProfileBanner url={profile.bannerUrl} className="h-32 sm:h-40">
          {isOwnProfile && (
            <ImageFileButton
              onFile={photos.banner.pick}
              disabled={photos.banner.busy}
              aria-label="Change background"
              title="Change background"
              className={`${CAMERA_CLASS} right-3 top-3 h-9 w-9`}
            >
              <CameraIcon className="h-4 w-4" />
            </ImageFileButton>
          )}
        </ProfileBanner>

        <div className="px-4 pb-4 sm:px-6 sm:pb-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="flex min-w-0 items-start gap-3 sm:gap-4">
              <div className="relative -mt-8 shrink-0 rounded-2xl bg-hive-surface p-1.5 shadow-hive sm:-mt-10">
                <HexAvatar
                  name={profile.displayName || profile.username}
                  src={profile.avatarUrl}
                  size="xl"
                />
                {isOwnProfile && (
                  <ImageFileButton
                    onFile={photos.avatar.pick}
                    disabled={photos.avatar.busy}
                    aria-label="Change profile photo"
                    title="Change profile photo"
                    className={`${CAMERA_CLASS} -bottom-1 -right-1 h-8 w-8`}
                  >
                    <CameraIcon className="h-3.5 w-3.5" />
                  </ImageFileButton>
                )}
              </div>
              <div className="min-w-0 pt-2.5">
                <h1 className="truncate text-xl font-extrabold tracking-tight text-hive-ink sm:text-2xl">
                  {profile.displayName || profile.username}
                </h1>
                <p className="text-xs font-semibold text-hive-muted">
                  u/{profile.username} · Member since {formatJoinDate(profile.createdAt)}
                </p>
                {profile.bio ? (
                  <p className="mt-1.5 max-w-[68ch] whitespace-pre-line break-words text-sm leading-relaxed text-hive-secondary">
                    {profile.bio}
                  </p>
                ) : (
                  isOwnProfile && (
                    <Link
                      to="/settings?tab=profile"
                      className="mt-1.5 inline-block text-sm font-semibold text-hive-honey hover:underline"
                    >
                      Add a bio
                    </Link>
                  )
                )}
              </div>
            </div>

            {!isOwnProfile && isAuthenticated && chatEnabled && (
              <Link
                to={`/chat/new/${encodeURIComponent(profile.username)}`}
                className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full sm:mt-3 bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] transition active:scale-95 hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                <ChatIcon className="h-3.5 w-3.5" />
                <span>Chat</span>
              </Link>
            )}

            {isOwnProfile && (
              <Link
                to="/settings?tab=profile"
                className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full sm:mt-3 border border-hive-border bg-hive-surface px-4 py-2 text-xs font-bold text-hive-ink transition active:scale-95 hover:border-hive-honey hover:text-hive-honey"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                <span>Edit Profile</span>
              </Link>
            )}
          </div>

          {isOwnProfile && (
            <>
              <PhotoStatus photo={photos.avatar} name="Profile photo" />
              <PhotoStatus photo={photos.banner} name="Background" />
            </>
          )}

          {/* Profile Stats */}
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-hive-border pt-4 sm:flex sm:flex-wrap sm:gap-6">
            {showNectar && (
              <>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-honey">
                    {formatCompact(postNectar + commentNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Total Nectar</p>
                </div>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-ink">
                    {formatCompact(postNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Post Nectar</p>
                </div>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-ink">
                    {formatCompact(commentNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Comment Nectar</p>
                </div>
              </>
            )}
            <div>
              <p className="tabular-nums text-base font-extrabold text-hive-ink">
                {userPosts.length}
                {postsHasMore ? '+' : ''}
              </p>
              <p className="text-xs text-hive-muted">Posts</p>
            </div>
            <div>
              <p className="tabular-nums text-base font-extrabold text-hive-ink">
                {userComments.length}
                {commentsHasMore ? '+' : ''}
              </p>
              <p className="text-xs text-hive-muted">Comments</p>
            </div>
          </div>
        </div>
      </section>

      <PastedPhotoDialog photos={photos} />
      <ImageDropOverlay show={photos.dragging} />

      {/* Activity Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hive-border bg-hive-surface p-1.5">
        <div
          className="no-scrollbar flex max-w-full flex-nowrap gap-1 overflow-x-auto overscroll-contain"
          role="tablist"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition active:scale-95 sm:px-4 ${
                tab === item.id
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:bg-hive-recessed hover:text-hive-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'posts' && (
          <div className="flex items-center gap-1 pr-1">
            {[
              { id: 'new', label: 'New', icon: ClockIcon },
              { id: 'top', label: 'Top', icon: TrophyIcon },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPostSort(id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  postSort === id
                    ? 'bg-hive-recessed text-hive-ink'
                    : 'text-hive-muted hover:text-hive-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'posts' && (
        <div className="space-y-3">
          {postsLoading ? (
            <div className="animate-pulse space-y-3">
              <div className="h-28 rounded-2xl bg-hive-surface" />
              <div className="h-28 rounded-2xl bg-hive-surface" />
            </div>
          ) : postsError ? (
            <div className="rounded-2xl border border-red-200 bg-hive-surface p-8 text-center dark:border-red-900/50">
              <p className="text-sm font-bold text-red-600 dark:text-red-400">
                {postsError.message || 'Could not load posts.'}
              </p>
              <button
                type="button"
                onClick={reloadPosts}
                className="mt-3 rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Retry
              </button>
            </div>
          ) : userPosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No posts published yet</p>
              {isOwnProfile && (
                <Link
                  to="/submit"
                  className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
                >
                  Create Your First Post
                </Link>
              )}
            </div>
          ) : (
            <>
              {userPosts.map((post) => (
                <PostCard key={post._id} post={post} />
              ))}
              <InfiniteScrollFooter
                hasMore={postsHasMore}
                loading={postsLoading}
                loadingMore={postsLoadingMore}
                loadMoreError={postsLoadMoreError}
                itemCount={userPosts.length}
                onLoadMore={loadMorePosts}
              />
            </>
          )}
        </div>
      )}

      {tab === 'comments' && (
        <div className="space-y-3">
          {commentsLoading ? (
            <div className="animate-pulse space-y-3">
              <div className="h-24 rounded-2xl bg-hive-surface" />
              <div className="h-24 rounded-2xl bg-hive-surface" />
            </div>
          ) : commentsError ? (
            <div className="rounded-2xl border border-red-200 bg-hive-surface p-8 text-center dark:border-red-900/50">
              <p className="text-sm font-bold text-red-600 dark:text-red-400">
                {commentsError.message || 'Could not load comments.'}
              </p>
              <button
                type="button"
                onClick={reloadComments}
                className="mt-3 rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Retry
              </button>
            </div>
          ) : userComments.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No comments yet</p>
            </div>
          ) : (
            <>
              {userComments.map((comment) => {
                const communityLabel =
                  comment.postInfo?.communityName || comment.communityName || 'hive';
                const postTitle = comment.postInfo?.title || comment.postTitle || 'Thread';
                return (
                  <Link
                    key={comment._id}
                    to={`/post/${comment.post}`}
                    className="block rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive transition hover:border-hive-borderStrong"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-hive-muted">
                      <CommentIcon className="h-3.5 w-3.5 text-hive-honey" />
                      <span className="font-bold text-hive-ink">h/{communityLabel}</span>
                      <span>·</span>
                      <span className="truncate">{postTitle}</span>
                      <span>·</span>
                      <time dateTime={comment.createdAt}>{formatTimeAgo(comment.createdAt)}</time>
                      {comment.editedAt && (
                        <span className="text-[11px] italic text-hive-muted">(edited)</span>
                      )}
                    </div>
                    <Markdown
                      text={comment.content}
                      links={false}
                      className="mt-2 text-sm leading-relaxed text-hive-secondary"
                    />
                    <p className="mt-2 tabular-nums text-xs font-bold text-hive-honey">
                      {comment.score} nectar
                    </p>
                  </Link>
                );
              })}
              <InfiniteScrollFooter
                hasMore={commentsHasMore}
                loading={commentsLoading}
                loadingMore={commentsLoadingMore}
                loadMoreError={commentsLoadMoreError}
                itemCount={userComments.length}
                onLoadMore={loadMoreComments}
              />
            </>
          )}
        </div>
      )}

      {tab === 'saved' && isOwnProfile && (
        <div className="space-y-3">
          {saved.loading ? (
            <div className="animate-pulse space-y-3">
              <div className="h-28 rounded-2xl bg-hive-surface" />
            </div>
          ) : saved.error ? (
            <div className="rounded-2xl border border-red-200 bg-hive-surface p-8 text-center dark:border-red-900/50">
              <p className="text-sm font-bold text-red-600 dark:text-red-400">
                {saved.error.message || 'Could not load saved posts.'}
              </p>
              <button
                type="button"
                onClick={saved.reload}
                className="mt-3 rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Retry
              </button>
            </div>
          ) : saved.posts.length === 0 && !saved.hasMore ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No saved posts yet</p>
              <p className="mt-1 text-xs text-hive-muted">
                Bookmark threads from your feed to find them here.
              </p>
            </div>
          ) : (
            <>
              {saved.posts.map((post) => (
                <PostCard key={post._id} post={post} />
              ))}
              <InfiniteScrollFooter
                hasMore={saved.hasMore}
                loading={saved.loading}
                loadingMore={saved.loadingMore}
                loadMoreError={saved.loadMoreError}
                itemCount={saved.posts.length}
                onLoadMore={saved.loadMore}
              />
            </>
          )}
        </div>
      )}
    </main>
  );
}
