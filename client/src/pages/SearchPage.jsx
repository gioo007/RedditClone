import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import HexAvatar from '../components/HexAvatar.jsx';
import { AlertCircleIcon, SearchIcon } from '../components/Icons.jsx';
import PostCard from '../components/PostCard.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { formatCompact } from '../utils/formatters.js';
import { applyPostMutationToList } from '../utils/hiveHelpers.js';

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = (searchParams.get('q') || '').trim();
  const { toggleJoinCommunity, communities: storeCommunities, subscribePostEvents } = useHive();

  const [inputValue, setInputValue] = useState(initialQuery);
  const [tab, setTab] = useState('all');
  const [results, setResults] = useState({ posts: [], communities: [], users: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const runSearch = useCallback(async (q) => {
    if (!q) {
      setResults({ posts: [], communities: [], users: [] });
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await socialService.search(q);
      const data = res?.data || {};
      setResults({
        posts: data.posts || [],
        communities: data.communities || [],
        users: data.users || [],
      });
    } catch (err) {
      setResults({ posts: [], communities: [], users: [] });
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setInputValue(initialQuery);
    runSearch(initialQuery);
  }, [initialQuery, runSearch]);

  useEffect(() => {
    return subscribePostEvents((event) => {
      setResults((prev) => ({
        ...prev,
        posts: applyPostMutationToList(prev.posts, event),
      }));
    });
  }, [subscribePostEvents]);

  function handleSubmit(event) {
    event.preventDefault();
    const cleaned = inputValue.trim();
    setSearchParams(cleaned ? { q: cleaned } : {});
  }

  const totalCount = results.posts.length + results.communities.length + results.users.length;

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      <form onSubmit={handleSubmit} className="relative">
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-hive-muted" />
        <input
          type="search"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Search hives, threads, or people…"
          className="h-12 w-full rounded-2xl border border-hive-border bg-hive-surface pl-11 pr-24 text-sm font-medium text-hive-ink shadow-hive placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
        />
        <button
          type="submit"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
        >
          Search
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-hive-border bg-hive-surface p-1">
          {[
            { id: 'all', label: `All (${totalCount})` },
            { id: 'posts', label: `Posts (${results.posts.length})` },
            { id: 'hives', label: `Hives (${results.communities.length})` },
            { id: 'people', label: `People (${results.users.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === item.id
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:text-hive-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {initialQuery && (
          <p className="text-xs text-hive-muted">
            Showing results for{' '}
            <span className="font-bold text-hive-ink">&ldquo;{initialQuery}&rdquo;</span>
          </p>
        )}
      </div>

      {!initialQuery ? (
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
          <h2 className="text-base font-bold text-hive-ink">Search HivePost</h2>
          <p className="mt-1 text-sm text-hive-muted">
            Enter a keyword above to find communities, members, and threads.
          </p>
        </div>
      ) : loading ? (
        <div className="animate-pulse space-y-3">
          <div className="h-24 rounded-2xl bg-hive-surface" />
          <div className="h-24 rounded-2xl bg-hive-surface" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-hive-surface p-10 text-center shadow-hive dark:border-red-900/50">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircleIcon className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-hive-ink">Search failed</h2>
          <p className="mt-1 text-sm text-hive-muted">
            {error.message || 'Could not reach the search service.'}
          </p>
          <button
            type="button"
            onClick={() => runSearch(initialQuery)}
            className="mt-4 rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
          >
            Retry
          </button>
        </div>
      ) : totalCount === 0 ? (
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
          <h2 className="text-base font-bold text-hive-ink">No matches found</h2>
          <p className="mt-1 text-sm text-hive-muted">
            Try a different keyword or browse active hives in Explore.
          </p>
          <Link
            to="/explore"
            className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
          >
            Explore Hives
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {(tab === 'all' || tab === 'hives') && results.communities.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-hive-ink">Hives</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {results.communities.map((hive) => {
                  const liveHive = storeCommunities.find((c) => c.name === hive.name) || hive;
                  return (
                    <div
                      key={hive._id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-hive-border bg-hive-surface p-3.5 shadow-hive"
                    >
                      <Link to={`/h/${hive.name}`} className="flex min-w-0 items-center gap-3">
                        <HexAvatar name={hive.name} src={hive.iconUrl} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-hive-ink">h/{hive.name}</p>
                          <p className="truncate text-xs text-hive-muted">
                            {formatCompact(liveHive.memberCount)} members · {hive.title}
                          </p>
                        </div>
                      </Link>
                      <button
                        type="button"
                        onClick={() => toggleJoinCommunity(hive.name, liveHive.isMember)}
                        className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition ${
                          liveHive.isMember
                            ? 'border border-hive-border bg-hive-recessed text-hive-ink'
                            : 'bg-hive-honey text-[#FFFDF8] dark:text-[#1F170E]'
                        }`}
                      >
                        {liveHive.isMember ? 'Joined' : 'Join'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {(tab === 'all' || tab === 'people') && results.users.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-hive-ink">People</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {results.users.map((person) => (
                  <Link
                    key={person._id}
                    to={`/u/${person.username}`}
                    className="flex items-center gap-3 rounded-2xl border border-hive-border bg-hive-surface p-3.5 shadow-hive transition hover:border-hive-borderStrong"
                  >
                    <HexAvatar
                      name={person.displayName || person.username}
                      src={person.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-hive-ink">
                        {person.displayName || person.username}
                      </p>
                      <p className="truncate text-xs text-hive-muted">
                        u/{person.username}
                        {person.karma
                          ? ` · ${formatCompact(
                              (person.karma.post || 0) + (person.karma.comment || 0)
                            )} nectar`
                          : ''}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {(tab === 'all' || tab === 'posts') && results.posts.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-extrabold text-hive-ink">Posts</h2>
              {results.posts.map((post) => (
                <PostCard key={post._id} post={post} />
              ))}
            </section>
          )}
        </div>
      )}
    </main>
  );
}
