import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/index.js';
import { useAuth } from '../context/AuthContext.jsx';

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'communities', label: 'Communities' },
  { id: 'users', label: 'Users' },
];

export default function SearchPage() {
  const { isAuthenticated } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = (searchParams.get('q') || '').trim();
  const rawType = searchParams.get('type') || 'all';
  const type = TABS.some((t) => t.id === rawType) ? rawType : 'all';

  const [communities, setCommunities] = useState([]);
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ nextCursor: null, hasMore: false, limit: 20 });
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [joiningName, setJoiningName] = useState('');

  const runSearch = useCallback(
    async ({ cursor = null, append = false, signal } = {}) => {
      if (!q) {
        setCommunities([]);
        setUsers([]);
        setPagination({ nextCursor: null, hasMore: false, limit: 20 });
        return;
      }

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError('');
      }

      try {
        const res = await api.search.query(
          { q, type, limit: 20, ...(cursor ? { cursor } : {}) },
          { signal }
        );
        const nextCommunities = res.data?.communities || [];
        const nextUsers = res.data?.users || [];

        if (append) {
          setCommunities((prev) => [...prev, ...nextCommunities]);
          setUsers((prev) => [...prev, ...nextUsers]);
        } else {
          setCommunities(nextCommunities);
          setUsers(nextUsers);
        }

        setPagination(res.pagination || { nextCursor: null, hasMore: false, limit: 20 });
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Search failed');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [q, type]
  );

  useEffect(() => {
    const controller = new AbortController();
    runSearch({ signal: controller.signal });
    return () => controller.abort();
  }, [runSearch]);

  function handleTabChange(nextType) {
    setSearchParams(q ? { q, type: nextType } : { type: nextType });
  }

  async function handleToggleMembership(community) {
    if (!isAuthenticated || joiningName) return;
    setJoiningName(community.name);
    try {
      const res = community.isMember
        ? await api.communities.leave(community.name)
        : await api.communities.join(community.name);
      const updated = res.data;
      setCommunities((prev) =>
        prev.map((c) =>
          c._id === community._id
            ? {
                ...c,
                isMember: updated?.isMember ?? !community.isMember,
                memberCount:
                  updated?.memberCount ??
                  Math.max(0, community.memberCount + (community.isMember ? -1 : 1)),
              }
            : c
        )
      );
    } catch (err) {
      setError(err?.message || 'Could not update community membership');
    } finally {
      setJoiningName('');
    }
  }

  const showCommunities = type === 'all' || type === 'communities';
  const showUsers = type === 'all' || type === 'users';
  const isEmpty =
    !loading &&
    !error &&
    q &&
    (!showCommunities || communities.length === 0) &&
    (!showUsers || users.length === 0);

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <div>
        <h1 className="text-lg font-bold text-reddit-ink">
          {q ? (
            <>
              Search results for <span className="text-reddit-orange">&ldquo;{q}&rdquo;</span>
            </>
          ) : (
            'Search'
          )}
        </h1>
      </div>

      <div className="flex gap-2 border-b border-reddit-border pb-2" role="tablist">
        {TABS.map((tab) => {
          const active = tab.id === type;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleTabChange(tab.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-reddit-ink text-white'
                  : 'bg-reddit-surface text-reddit-muted hover:bg-zinc-200 hover:text-reddit-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {!q && (
        <div className="rounded border border-reddit-border bg-reddit-surface p-8 text-center text-sm text-reddit-muted">
          Type a query in the search bar above to find communities and users.
        </div>
      )}

      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-16 animate-pulse rounded border border-reddit-border bg-reddit-surface p-4"
            />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="rounded border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          {error}{' '}
          <button type="button" onClick={() => runSearch()} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      {isEmpty && (
        <div className="rounded border border-reddit-border bg-reddit-surface p-8 text-center text-sm text-reddit-muted">
          No matching {type === 'all' ? 'communities or users' : type} found for &ldquo;{q}&rdquo;.
        </div>
      )}

      {!loading && showCommunities && communities.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wide text-reddit-muted">
              Communities
            </h2>
            {type === 'all' && communities.length >= pagination.limit && (
              <button
                type="button"
                onClick={() => handleTabChange('communities')}
                className="text-xs font-semibold text-reddit-blue hover:underline"
              >
                See all communities →
              </button>
            )}
          </div>
          <div className="divide-y divide-reddit-border rounded border border-reddit-border bg-reddit-surface">
            {communities.map((community) => (
              <div key={community._id} className="flex items-center justify-between gap-4 p-4">
                <Link to={`/r/${community.name}`} className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-reddit-orange text-xs font-extrabold text-white">
                    r/
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-reddit-ink hover:underline">
                        r/{community.name}
                      </span>
                      <span className="text-xs text-reddit-muted">
                        • {community.memberCount.toLocaleString()} members
                      </span>
                    </div>
                    {community.description && (
                      <p className="mt-0.5 line-clamp-2 text-xs text-zinc-600">
                        {community.description}
                      </p>
                    )}
                  </div>
                </Link>

                {isAuthenticated && (
                  <button
                    type="button"
                    disabled={joiningName === community.name}
                    onClick={() => handleToggleMembership(community)}
                    className={`shrink-0 rounded-full px-4 py-1 text-xs font-bold transition disabled:opacity-50 ${
                      community.isMember
                        ? 'border border-reddit-blue text-reddit-blue hover:bg-blue-50'
                        : 'bg-reddit-blue text-white hover:bg-reddit-blueHover'
                    }`}
                  >
                    {joiningName === community.name
                      ? '...'
                      : community.isMember
                        ? 'Joined'
                        : 'Join'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && showUsers && users.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wide text-reddit-muted">Users</h2>
            {type === 'all' && users.length >= pagination.limit && (
              <button
                type="button"
                onClick={() => handleTabChange('users')}
                className="text-xs font-semibold text-reddit-blue hover:underline"
              >
                See all users →
              </button>
            )}
          </div>
          <div className="divide-y divide-reddit-border rounded border border-reddit-border bg-reddit-surface">
            {users.map((user) => (
              <Link
                key={user._id}
                to={`/u/${user.username}`}
                className="flex items-center gap-3 p-4 hover:bg-zinc-50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-reddit-blue text-xs font-extrabold text-white">
                  u/
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-reddit-ink">u/{user.username}</div>
                  {user.displayName && (
                    <div className="truncate text-xs text-reddit-muted">{user.displayName}</div>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!loading && pagination.hasMore && pagination.nextCursor && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => runSearch({ cursor: pagination.nextCursor, append: true })}
            className="rounded-full border border-reddit-blue bg-reddit-surface px-5 py-1.5 text-xs font-bold text-reddit-blue transition hover:bg-blue-50 disabled:opacity-50"
          >
            {loadingMore ? 'Loading...' : 'Load more'}
          </button>
        </div>
      )}
    </main>
  );
}
