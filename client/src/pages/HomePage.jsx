import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL, USE_MOCKS } from '../api/index.js';
import { socialService } from '../api/socialService.js';
import HexAvatar from '../components/HexAvatar.jsx';
import {
  AlertCircleIcon,
  BeeIcon,
  BookmarkIcon,
  ClockIcon,
  FlameIcon,
  ImageIcon,
  LinkIcon,
  PlusIcon,
  SparkleIcon,
  TrophyIcon,
} from '../components/Icons.jsx';
import InfiniteScrollFooter from '../components/InfiniteScrollFooter.jsx';
import PostCard from '../components/PostCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { useApiHealth } from '../hooks/useApiHealth.js';
import { useCursorPagination } from '../hooks/useCursorPagination.js';
import { useSavedPosts } from '../hooks/useSavedPosts.js';
import { formatCompact } from '../utils/formatters.js';
import { applyPostMutationToList } from '../utils/hiveHelpers.js';

function FeedSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading posts">
      {[1, 2, 3].map((item) => (
        <div
          key={item}
          className="flex animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-4"
        >
          <div className="mr-4 h-20 w-8 rounded-lg bg-hive-recessed" />
          <div className="flex-1 space-y-2.5">
            <div className="h-3 w-44 rounded bg-hive-recessed" />
            <div className="h-5 w-3/4 rounded bg-hive-recessed" />
            <div className="h-3.5 w-full rounded bg-hive-recessed" />
            <div className="h-3.5 w-2/3 rounded bg-hive-recessed" />
          </div>
        </div>
      ))}
    </div>
  );
}

function createFeedSeed() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function HomePage({ mode = 'home' }) {
  const { communities, activeUser, isAuthenticated, toggleJoinCommunity, subscribePostEvents } =
    useHive();
  const { isLoading: authLoading } = useAuth();
  const { prefs, updatePrefs } = usePreferences();
  const { loading: healthLoading, health } = useApiHealth();

  const defaultSort =
    mode === 'popular'
      ? 'popular'
      : ['best', 'new', 'top'].includes(prefs.defaultSort)
        ? prefs.defaultSort
        : 'best';
  const [sort, setSort] = useState(defaultSort);
  const [feedScope, setFeedScope] = useState('joined');
  const [feedSeed, setFeedSeed] = useState(createFeedSeed);
  const prevDefaultSortRef = useRef(prefs.defaultSort);

  useEffect(() => {
    if (prevDefaultSortRef.current === prefs.defaultSort) return;
    prevDefaultSortRef.current = prefs.defaultSort;
    if (mode !== 'home') return;
    setSort(['best', 'new', 'top'].includes(prefs.defaultSort) ? prefs.defaultSort : 'best');
    setFeedSeed(createFeedSeed());
  }, [mode, prefs.defaultSort]);

  const effectiveFeedScope = !isAuthenticated ? 'all' : mode === 'home' ? feedScope : 'all';

  const isDynamicSort = sort === 'best' || sort === 'popular';

  const feedFetcher = useCallback(
    ({ cursor, limit }) => {
      const params = {
        sort,
        limit,
        ...(cursor ? { cursor } : isDynamicSort ? { seed: feedSeed } : {}),
      };
      if (mode === 'popular' || effectiveFeedScope === 'all') {
        return socialService.getPopularPosts(params);
      }
      return socialService.getFeed(params);
    },
    [mode, effectiveFeedScope, sort, isDynamicSort, feedSeed]
  );

  const {
    items: feedPosts,
    setItems: setFeedPosts,
    loading: feedLoading,
    loadingMore,
    error: feedError,
    loadMoreError,
    hasMore,
    loadMore,
    reload,
  } = useCursorPagination({
    fetcher: feedFetcher,
    deps: [mode, effectiveFeedScope, sort, isAuthenticated, isDynamicSort ? feedSeed : 'static'],
    enabled: mode !== 'saved' && !authLoading,
    limit: 20,
  });

  // Keep visible posts synchronized with mutations (votes, edits, summaries, deletes, mod-removes)
  useEffect(() => {
    return subscribePostEvents((event) => {
      setFeedPosts((prev) => applyPostMutationToList(prev, event));
    });
  }, [subscribePostEvents, setFeedPosts]);

  const saved = useSavedPosts({ enabled: mode === 'saved' });
  const list =
    mode === 'saved'
      ? { ...saved, loading: saved.loading || authLoading }
      : {
          posts: feedPosts,
          loading: feedLoading || authLoading,
          loadingMore,
          error: feedError,
          loadMoreError,
          hasMore,
          loadMore,
          reload,
        };
  const signedOutOfSaved = mode === 'saved' && !isAuthenticated;

  const trendingHives = useMemo(
    () => [...communities].sort((a, b) => b.memberCount - a.memberCount).slice(0, 5),
    [communities]
  );

  const pageHeading =
    mode === 'saved'
      ? 'Saved Posts'
      : mode === 'popular'
        ? 'Buzzing Across HivePost'
        : 'Your Hive Feed';

  const pageSubcopy =
    mode === 'saved'
      ? 'Threads you bookmarked to revisit later.'
      : mode === 'popular'
        ? 'Buzzing conversations ranked by popularity and momentum across all hives.'
        : 'Posts from your joined hives mixed with recommended threads — refreshes dynamically.';

  const sortTabs =
    mode === 'popular'
      ? [
          { id: 'popular', label: 'Popular', icon: FlameIcon },
          { id: 'top', label: 'Top', icon: TrophyIcon },
          { id: 'new', label: 'New', icon: ClockIcon },
        ]
      : [
          { id: 'best', label: 'For You', icon: SparkleIcon },
          { id: 'new', label: 'New', icon: ClockIcon },
          { id: 'top', label: 'Top', icon: TrophyIcon },
        ];

  return (
    <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Main feed column */}
      <section className="space-y-4 xl:col-span-8">
        {/* Feed header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-hive-ink">{pageHeading}</h1>
            <p className="mt-0.5 text-sm text-hive-muted">{pageSubcopy}</p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-hive-border bg-hive-surface p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => updatePrefs({ density: 'comfortable' })}
              className={`rounded-lg px-2.5 py-1 transition ${
                prefs.density === 'comfortable'
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:text-hive-ink'
              }`}
            >
              Card
            </button>
            <button
              type="button"
              onClick={() => updatePrefs({ density: 'compact' })}
              className={`rounded-lg px-2.5 py-1 transition ${
                prefs.density === 'compact'
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:text-hive-ink'
              }`}
            >
              Compact
            </button>
          </div>
        </div>

        {/* Quick composer bar */}
        {mode !== 'saved' && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-hive-border bg-hive-surface p-3 shadow-hive">
            {isAuthenticated ? (
              <>
                <HexAvatar
                  name={activeUser?.displayName || activeUser?.username || 'H'}
                  src={activeUser?.avatarUrl}
                  size="sm"
                />
                <Link
                  to="/submit"
                  className="flex-1 rounded-full border border-hive-border bg-hive-recessed/70 px-4 py-2 text-sm text-hive-muted transition hover:border-hive-honey/60 hover:bg-hive-elevated hover:text-hive-ink"
                >
                  Start a conversation in a hive…
                </Link>
                <Link
                  to="/submit?type=image"
                  aria-label="Create image post"
                  className="hidden h-9 w-9 items-center justify-center rounded-xl text-hive-muted transition hover:bg-hive-nectar hover:text-hive-honey sm:flex"
                >
                  <ImageIcon className="h-[18px] w-[18px]" />
                </Link>
                <Link
                  to="/submit?type=link"
                  aria-label="Create link post"
                  className="hidden h-9 w-9 items-center justify-center rounded-xl text-hive-muted transition hover:bg-hive-nectar hover:text-hive-honey sm:flex"
                >
                  <LinkIcon className="h-[18px] w-[18px]" />
                </Link>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-xs font-medium text-hive-secondary">
                  Sign in to publish posts, vote, and personalize your hive feed.
                </p>
                <div className="flex items-center gap-2">
                  <Link
                    to="/login"
                    className="rounded-full border border-hive-border px-3.5 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
                  >
                    Sign In
                  </Link>
                  <Link
                    to="/signup"
                    className="rounded-full bg-hive-honey px-3.5 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
                  >
                    Join Hive
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sort & filter toolbar */}
        {mode !== 'saved' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hive-border bg-hive-surface px-3 py-2">
            <div className="flex items-center gap-1" role="tablist" aria-label="Sort posts">
              {sortTabs.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={sort === id}
                  onClick={() => {
                    if (sort === id && (id === 'best' || id === 'popular')) {
                      setFeedSeed(createFeedSeed());
                    } else {
                      if (id === 'best' || id === 'popular') {
                        setFeedSeed(createFeedSeed());
                      }
                      setSort(id);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition active:scale-95 ${
                    sort === id
                      ? 'bg-hive-nectar text-hive-honey'
                      : 'text-hive-muted hover:bg-hive-recessed hover:text-hive-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {mode === 'home' && isAuthenticated && (
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setFeedScope('joined')}
                  className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    feedScope === 'joined'
                      ? 'bg-hive-ink text-hive-surface'
                      : 'bg-hive-recessed text-hive-secondary hover:text-hive-ink'
                  }`}
                >
                  My Feed
                </button>
                <button
                  type="button"
                  onClick={() => setFeedScope('all')}
                  className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    feedScope === 'all'
                      ? 'bg-hive-ink text-hive-surface'
                      : 'bg-hive-recessed text-hive-secondary hover:text-hive-ink'
                  }`}
                >
                  All Hives
                </button>
              </div>
            )}
          </div>
        )}

        {/* Feed list */}
        {list.loading ? (
          <FeedSkeleton />
        ) : list.error ? (
          <div className="rounded-2xl border border-red-200 bg-hive-surface px-6 py-10 text-center shadow-hive dark:border-red-900/50">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircleIcon className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-bold text-hive-ink">Could not load posts</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-hive-muted">
              {list.error.message || 'The API returned an error while loading this feed.'}
            </p>
            <button
              type="button"
              onClick={list.reload}
              className="mt-4 rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
            >
              Retry
            </button>
          </div>
        ) : list.posts.length === 0 && !list.hasMore ? (
          <div className="rounded-2xl border border-hive-border bg-hive-surface px-6 py-12 text-center shadow-hive">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-hive-nectar text-hive-honey">
              {mode === 'saved' ? (
                <BookmarkIcon className="h-6 w-6" />
              ) : (
                <BeeIcon className="h-6 w-6" />
              )}
            </div>
            <h2 className="mt-3 text-base font-bold text-hive-ink">
              {signedOutOfSaved
                ? 'Sign in to see your saved posts'
                : mode === 'saved'
                  ? 'No saved posts yet'
                  : 'No posts in this view yet'}
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-hive-muted">
              {signedOutOfSaved
                ? 'Saved posts are kept with your account, so you can find them on any device.'
                : mode === 'saved'
                  ? 'Tap Save on any thread in your feed to keep it right here.'
                  : 'Be the first bee to start a thread or explore more hives.'}
            </p>
            <div className="mt-5 flex justify-center gap-2.5">
              <Link
                to={!isAuthenticated ? '/login' : mode === 'saved' ? '/' : '/submit'}
                className="rounded-full bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                {!isAuthenticated ? 'Sign In' : mode === 'saved' ? 'Browse Feed' : 'Create Post'}
              </Link>
              <Link
                to="/explore"
                className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
              >
                Explore Hives
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {list.posts.map((post) => (
              <PostCard key={post._id} post={post} />
            ))}

            <InfiniteScrollFooter
              hasMore={list.hasMore}
              loading={list.loading}
              loadingMore={list.loadingMore}
              loadMoreError={list.loadMoreError}
              itemCount={list.posts.length}
              onLoadMore={list.loadMore}
            />
          </div>
        )}
      </section>

      {/* Right sidebar */}
      <aside className="space-y-4 xl:col-span-4">
        {/* Welcome / CTA Card */}
        <div className="overflow-hidden rounded-2xl border border-hive-border bg-hive-surface shadow-hive">
          <div className="honeycomb-bg border-b border-hive-border bg-gradient-to-br from-[#FFC933]/30 via-hive-nectar to-hive-surface px-4 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-hive-honey text-[#FFFDF8] dark:text-[#1F170E]">
                <BeeIcon className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-hive-ink">Welcome to HivePost</h2>
                <p className="text-xs text-hive-secondary">{communities.length} active hives</p>
              </div>
            </div>
          </div>
          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-hive-secondary">
              Share ideas, gather nectar from thoughtful replies, and build topic-focused hives with
              your favorite communities.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Link
                to={isAuthenticated ? '/submit' : '/login'}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-hive-honey px-3 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>{isAuthenticated ? 'New Post' : 'Sign In'}</span>
              </Link>
              <Link
                to="/explore?create=1"
                className="inline-flex items-center justify-center rounded-xl border border-hive-border bg-hive-surface px-3 py-2 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
              >
                Create Hive
              </Link>
            </div>
          </div>
        </div>

        {/* Trending Hives */}
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-hive-ink">Trending Hives</h2>
            <Link to="/explore" className="text-xs font-bold text-hive-honey hover:underline">
              See all
            </Link>
          </div>
          {trendingHives.length === 0 ? (
            <p className="text-xs text-hive-muted">No communities available yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {trendingHives.map((hive) => (
                <li key={hive._id} className="flex items-center justify-between gap-2.5">
                  <Link
                    to={`/h/${hive.name}`}
                    className="flex min-w-0 items-center gap-2.5 transition hover:opacity-85"
                  >
                    <HexAvatar
                      name={hive.name}
                      src={hive.iconUrl}
                      size="sm"
                      accent={hive.accentColor}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-hive-ink">h/{hive.name}</p>
                      <p className="tabular-nums text-[11px] text-hive-muted">
                        {formatCompact(hive.memberCount)} members
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleJoinCommunity(hive.name, hive.isMember)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition ${
                      hive.isMember
                        ? 'border border-hive-border bg-hive-recessed text-hive-ink hover:border-hive-honey hover:text-hive-honey'
                        : 'bg-hive-honey text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]'
                    }`}
                  >
                    {hive.isMember ? 'Joined' : 'Join'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Subtle API connection footer */}
        <div className="rounded-2xl border border-hive-border bg-hive-surface/80 p-3.5 text-xs text-hive-muted">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-semibold text-hive-secondary">
              <span
                className={`h-2 w-2 rounded-full ${
                  healthLoading
                    ? 'bg-hive-amber'
                    : USE_MOCKS
                      ? 'bg-hive-honey'
                      : health
                        ? 'bg-emerald-500'
                        : 'bg-red-500'
                }`}
              />
              {USE_MOCKS
                ? 'Mock Hive Adapter'
                : health
                  ? 'Express API Connected'
                  : 'Express API Offline'}
            </span>
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="font-bold text-hive-honey hover:underline"
            >
              API Docs
            </a>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed">
            HivePost Client · Built on the OpenAPI contract. Switch{' '}
            <code className="rounded bg-hive-recessed px-1 py-0.5 font-mono text-[10px] text-hive-ink">
              VITE_USE_MOCKS
            </code>{' '}
            anytime.
          </p>
        </div>
      </aside>
    </main>
  );
}
