import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/index.js';

const DEBOUNCE_MS = 250;

export default function SearchBar() {
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ communities: [], users: [] });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = query.trim();

  const flatItems = useMemo(() => {
    const items = [];
    for (const c of results.communities) {
      items.push({ kind: 'community', id: c._id, label: `r/${c.name}`, to: `/r/${c.name}`, data: c });
    }
    for (const u of results.users) {
      items.push({ kind: 'user', id: u._id, label: `u/${u.username}`, to: `/u/${u.username}`, data: u });
    }
    return items;
  }, [results]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!trimmed) {
      setResults({ communities: [], users: [] });
      setLoading(false);
      setActiveIndex(-1);
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.search.query(
          { q: trimmed, type: 'all', limit: 5 },
          { signal: controller.signal }
        );
        setResults({
          communities: res.data?.communities || [],
          users: res.data?.users || [],
        });
        setActiveIndex(-1);
        setOpen(true);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setResults({ communities: [], users: [] });
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  function goToFullSearch() {
    if (!trimmed) return;
    setOpen(false);
    setActiveIndex(-1);
    navigate(`/search?q=${encodeURIComponent(trimmed)}&type=all`);
  }

  function handleSelect(item) {
    setOpen(false);
    setActiveIndex(-1);
    setQuery('');
    navigate(item.to);
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open && trimmed) setOpen(true);
      setActiveIndex((prev) => (flatItems.length === 0 ? -1 : (prev + 1) % flatItems.length));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        flatItems.length === 0 ? -1 : (prev - 1 + flatItems.length) % flatItems.length
      );
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && flatItems[activeIndex]) {
        handleSelect(flatItems[activeIndex]);
      } else {
        goToFullSearch();
      }
    }
  }

  const hasResults = flatItems.length > 0;

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim()) setOpen(true);
        }}
        onFocus={() => {
          if (trimmed) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Search communities and users"
        aria-label="Search communities and users"
        aria-expanded={open}
        aria-autocomplete="list"
        className="w-full rounded-full border border-reddit-border bg-zinc-100 px-4 py-1.5 text-sm text-reddit-ink placeholder:text-reddit-muted focus:border-reddit-blue focus:bg-white focus:outline-none"
      />

      {open && trimmed && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-reddit-border bg-reddit-surface shadow-lg"
        >
          {loading && (
            <div className="px-4 py-3 text-xs text-reddit-muted">Searching for &ldquo;{trimmed}&rdquo;...</div>
          )}

          {!loading && !hasResults && (
            <div className="px-4 py-3 text-xs text-reddit-muted">
              No communities or users found for &ldquo;{trimmed}&rdquo;.
            </div>
          )}

          {!loading && results.communities.length > 0 && (
            <div>
              <div className="bg-zinc-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-reddit-muted">
                Communities
              </div>
              {results.communities.map((community, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={community._id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(flatItems[idx])}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      isActive ? 'bg-zinc-100' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-reddit-orange text-[10px] font-bold text-white">
                        r/
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-reddit-ink">
                          r/{community.name}
                        </div>
                        {community.title && community.title !== community.name && (
                          <div className="truncate text-[11px] text-reddit-muted">
                            {community.title}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="ml-2 shrink-0 text-[11px] text-reddit-muted">
                      {community.memberCount.toLocaleString()} members
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!loading && results.users.length > 0 && (
            <div>
              <div className="border-t border-reddit-border bg-zinc-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-reddit-muted">
                Users
              </div>
              {results.users.map((user, uIdx) => {
                const flatIdx = results.communities.length + uIdx;
                const isActive = flatIdx === activeIndex;
                return (
                  <button
                    key={user._id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(flatItems[flatIdx])}
                    onMouseEnter={() => setActiveIndex(flatIdx)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs ${
                      isActive ? 'bg-zinc-100' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-reddit-blue text-[10px] font-bold text-white">
                      u/
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-reddit-ink">u/{user.username}</div>
                      {user.displayName && (
                        <div className="truncate text-[11px] text-reddit-muted">
                          {user.displayName}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {!loading && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={goToFullSearch}
              className="w-full border-t border-reddit-border bg-zinc-50 px-3 py-2 text-left text-xs font-semibold text-reddit-blue hover:bg-zinc-100"
            >
              Search all results for &ldquo;{trimmed}&rdquo; →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
