import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import EditCommunityModal from '../components/EditCommunityModal.jsx';
import HexAvatar from '../components/HexAvatar.jsx';
import {
  AlertCircleIcon,
  ClockIcon,
  PlusIcon,
  SettingsIcon,
  ShieldIcon,
  TrophyIcon,
} from '../components/Icons.jsx';
import InfiniteScrollFooter from '../components/InfiniteScrollFooter.jsx';
import PostCard from '../components/PostCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { useCursorPagination } from '../hooks/useCursorPagination.js';
import { formatCompact, formatJoinDate } from '../utils/formatters.js';
import { applyPostMutationToList, isUserCommunityModerator } from '../utils/hiveHelpers.js';

export default function CommunityPage() {
  const { communityName } = useParams();
  const { isLoading: authLoading } = useAuth();
  const {
    activeUser,
    isAuthenticated,
    toggleJoinCommunity,
    subscribePostEvents,
    subscribeCommunityEvents,
  } = useHive();

  const [hive, setHive] = useState(null);
  const [hiveLoading, setHiveLoading] = useState(true);
  const [hiveError, setHiveError] = useState(null);
  const [sort, setSort] = useState('new');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const communityRequestIdRef = useRef(0);

  const loadCommunity = useCallback(async () => {
    const requestId = ++communityRequestIdRef.current;
    if (!communityName) return;
    setHiveLoading(true);
    setHiveError(null);
    try {
      const res = await socialService.getCommunity(communityName);
      if (communityRequestIdRef.current === requestId) {
        setHive(res?.data || null);
      }
    } catch (err) {
      if (communityRequestIdRef.current === requestId) {
        setHive(null);
        setHiveError(err);
      }
    } finally {
      if (communityRequestIdRef.current === requestId) {
        setHiveLoading(false);
      }
    }
  }, [communityName]);

  useEffect(() => {
    if (authLoading) return undefined;
    loadCommunity();
    return () => {
      communityRequestIdRef.current += 1;
    };
  }, [loadCommunity, authLoading, isAuthenticated]);

  useEffect(() => {
    return subscribeCommunityEvents((event) => {
      if (!event || !communityName) return;
      if (event.communityName?.toLowerCase() !== communityName.toLowerCase()) return;
      if (event.type === 'patched') {
        setHive((prev) => (prev ? { ...prev, ...event.patch } : prev));
      } else if (event.type === 'replaced') {
        setHive((prev) => (prev ? { ...prev, ...event.community } : event.community));
      }
    });
  }, [communityName, subscribeCommunityEvents]);

  const postsFetcher = useCallback(
    ({ cursor, limit }) =>
      socialService.getCommunityPosts(communityName, {
        sort,
        limit,
        ...(cursor ? { cursor } : {}),
      }),
    [communityName, sort]
  );

  const {
    items: hivePosts,
    setItems: setHivePosts,
    loading: postsLoading,
    loadingMore,
    error: postsError,
    loadMoreError,
    hasMore,
    loadMore,
    reload: reloadPosts,
  } = useCursorPagination({
    fetcher: postsFetcher,
    deps: [communityName, sort, isAuthenticated],
    enabled: !authLoading && Boolean(hive),
    limit: 20,
  });

  useEffect(() => {
    return subscribePostEvents((event) => {
      setHivePosts((prev) => applyPostMutationToList(prev, event));
      if (event?.type === 'deleted' || event?.type === 'removed') {
        setHive((prev) =>
          prev ? { ...prev, postCount: Math.max(0, (prev.postCount || 0) - 1) } : prev
        );
      }
    });
  }, [subscribePostEvents, setHivePosts]);

  if ((hiveLoading || authLoading) && !hive) {
    return (
      <main className="mx-auto max-w-6xl space-y-5">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-28 rounded-xl bg-hive-recessed" />
          <div className="mt-4 h-6 w-56 rounded bg-hive-recessed" />
          <div className="mt-2 h-4 w-72 rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (hiveError && hiveError.statusCode !== 404) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-red-200 bg-hive-surface p-10 text-center shadow-hive dark:border-red-900/50">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircleIcon className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-lg font-extrabold text-hive-ink">
            Unable to load h/{communityName}
          </h1>
          <p className="mt-1 text-sm text-hive-muted">
            {hiveError.message || 'Check your connection or API server and try again.'}
          </p>
          <button
            type="button"
            onClick={loadCommunity}
            className="mt-5 rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!hive) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">Hive h/{communityName} not found</h1>
          <p className="mt-1 text-sm text-hive-muted">
            This hive hasn&apos;t been built yet. You can create it in Explore!
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Link
              to="/explore?create=1"
              className="rounded-full bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
            >
              Create h/{communityName}
            </Link>
            <Link
              to="/explore"
              className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
            >
              Explore Hives
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const canModerate = isUserCommunityModerator(hive, activeUser);

  return (
    <main className="mx-auto max-w-6xl space-y-5">
      {/* Hive Banner Header */}
      <section className="overflow-hidden rounded-2xl border border-hive-border bg-hive-surface shadow-hive">
        <div
          className="honeycomb-bg h-28 bg-gradient-to-r from-[#F59E0B]/35 via-[#FFC933]/30 to-[#E07A00]/25 bg-cover bg-center sm:h-36"
          style={
            hive.bannerUrl
              ? { backgroundImage: `url("${encodeURI(hive.bannerUrl).replace(/"/g, '%22')}")` }
              : undefined
          }
        />
        <div className="flex flex-col gap-3 px-4 pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4 sm:px-5 sm:pb-5">
          <div className="-mt-7 flex min-w-0 items-end gap-3 sm:-mt-8 sm:gap-4">
            <div className="shrink-0 rounded-2xl bg-hive-surface p-1.5 shadow-hive">
              <HexAvatar name={hive.name} src={hive.iconUrl} size="lg" accent={hive.accentColor} />
            </div>
            <div className="min-w-0 pb-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-extrabold tracking-tight text-hive-ink sm:text-2xl">
                  {hive.title}
                </h1>
                {canModerate && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-hive-nectar px-2.5 py-0.5 text-[11px] font-bold text-hive-honey">
                    <ShieldIcon className="h-3 w-3" />
                    <span>Moderator</span>
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-hive-muted">
                h/{hive.name} · {formatCompact(hive.memberCount)} bees · Created{' '}
                {formatJoinDate(hive.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canModerate && (
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3.5 py-2 text-xs font-bold text-hive-ink transition active:scale-95 hover:border-hive-honey hover:text-hive-honey sm:px-4"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                <span>Mod Settings</span>
              </button>
            )}
            <Link
              to={`/submit?hive=${encodeURIComponent(hive.name)}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3.5 py-2 text-xs font-bold text-hive-ink transition active:scale-95 hover:bg-hive-recessed sm:px-4"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              <span>Create Post</span>
            </Link>
            <button
              type="button"
              onClick={() => toggleJoinCommunity(hive.name, hive.isMember)}
              className={`rounded-full px-4 py-2 text-xs font-bold transition active:scale-95 sm:px-5 ${
                hive.isMember
                  ? 'border border-hive-border bg-hive-recessed text-hive-ink hover:border-hive-honey hover:text-hive-honey'
                  : 'bg-hive-honey text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]'
              }`}
            >
              {hive.isMember ? 'Joined' : 'Join Hive'}
            </button>
          </div>
        </div>
      </section>

      {/* Two-column body */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="space-y-4 xl:col-span-8">
          <div
            className="flex items-center gap-1 rounded-2xl border border-hive-border bg-hive-surface px-3 py-2"
            role="tablist"
            aria-label="Sort community posts"
          >
            {[
              { id: 'new', label: 'New', icon: ClockIcon },
              { id: 'top', label: 'Top', icon: TrophyIcon },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={sort === id}
                onClick={() => setSort(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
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

          {postsLoading ? (
            <div className="animate-pulse space-y-3">
              <div className="h-32 rounded-2xl bg-hive-surface" />
              <div className="h-32 rounded-2xl bg-hive-surface" />
            </div>
          ) : postsError ? (
            <div className="rounded-2xl border border-red-200 bg-hive-surface px-6 py-10 text-center dark:border-red-900/50">
              <p className="text-sm font-bold text-red-600 dark:text-red-400">
                {postsError.message || 'Could not load community posts.'}
              </p>
              <button
                type="button"
                onClick={reloadPosts}
                className="mt-4 rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Retry
              </button>
            </div>
          ) : hivePosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface px-6 py-12 text-center">
              <h2 className="text-base font-bold text-hive-ink">No threads in h/{hive.name} yet</h2>
              <p className="mt-1 text-sm text-hive-muted">
                Kick off the first conversation in this hive.
              </p>
              <Link
                to={`/submit?hive=${encodeURIComponent(hive.name)}`}
                className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Write First Post
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {hivePosts.map((post) => (
                <PostCard key={post._id} post={post} hideCommunity isModerator={canModerate} />
              ))}

              <InfiniteScrollFooter
                hasMore={hasMore}
                loading={postsLoading}
                loadingMore={loadingMore}
                loadMoreError={loadMoreError}
                itemCount={hivePosts.length}
                onLoadMore={loadMore}
              />
            </div>
          )}
        </section>

        <aside className="space-y-4 xl:col-span-4">
          <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
            <h2 className="text-sm font-extrabold text-hive-ink">About h/{hive.name}</h2>
            <p className="mt-2 text-xs leading-relaxed text-hive-secondary">{hive.description}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-hive-border pt-3.5">
              <div>
                <p className="tabular-nums text-base font-extrabold text-hive-ink">
                  {formatCompact(hive.memberCount)}
                </p>
                <p className="text-[11px] font-medium text-hive-muted">Members</p>
              </div>
              <div>
                <p className="tabular-nums text-base font-extrabold text-hive-ink">
                  {formatCompact(hive.postCount ?? hivePosts.length)}
                </p>
                <p className="text-[11px] font-medium text-hive-muted">Threads</p>
              </div>
            </div>
          </div>

          {(hive.rules?.length > 0 || canModerate) && (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldIcon className="h-4 w-4 text-hive-honey" />
                  <h2 className="text-sm font-extrabold text-hive-ink">Hive Rules</h2>
                </div>
                {canModerate && (
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(true)}
                    className="text-xs font-bold text-hive-honey hover:underline"
                  >
                    Edit
                  </button>
                )}
              </div>

              {hive.rules?.length > 0 ? (
                <ol className="mt-3 space-y-2.5 text-xs">
                  {hive.rules.map((rule, idx) => (
                    <li key={`${rule.title}-${idx}`} className="rounded-xl bg-hive-recessed/60 p-3">
                      <p className="font-bold text-hive-ink">
                        {idx + 1}. {rule.title}
                      </p>
                      {rule.description && (
                        <p className="mt-1 leading-relaxed text-hive-secondary">
                          {rule.description}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-2.5 text-xs text-hive-muted">
                  No rules set yet. Click Edit to add community guidelines.
                </p>
              )}
            </div>
          )}

          {hive.moderators?.length > 0 && (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
              <h2 className="text-sm font-extrabold text-hive-ink">Hive Keepers</h2>
              <ul className="mt-3 space-y-2">
                {hive.moderators.map((mod) => (
                  <li key={mod._id}>
                    <Link
                      to={`/u/${mod.username}`}
                      className="flex items-center gap-2.5 rounded-xl p-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
                    >
                      <HexAvatar name={mod.username} src={mod.avatarUrl} size="xs" />
                      <span>u/{mod.username}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {editModalOpen && (
        <EditCommunityModal
          community={hive}
          onClose={() => setEditModalOpen(false)}
          onSaved={(updated) => setHive((prev) => ({ ...prev, ...updated }))}
        />
      )}
    </main>
  );
}
