import { useCallback, useEffect, useRef, useState } from 'react';

function mergeUniqueById(existing, incoming) {
  const seen = new Set(existing.map((item) => item._id));
  const merged = [...existing];
  incoming.forEach((item) => {
    if (!seen.has(item._id)) {
      seen.add(item._id);
      merged.push(item);
    }
  });
  return merged;
}

/**
 * Cursor-based pagination hook matching OpenAPI `{ data, pagination: { nextCursor, hasMore, limit } }`.
 * Handles stale-request cancellation, deduplication, and in-flight loadMore locking.
 */
export function useCursorPagination({ fetcher, deps = [], enabled = true, limit = 20 }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [loadMoreError, setLoadMoreError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const requestIdRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const cursorRef = useRef(null);
  const hasMoreRef = useRef(false);

  const loadInitial = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    loadingMoreRef.current = false;
    cursorRef.current = null;
    hasMoreRef.current = false;

    if (!enabled) {
      setItems([]);
      setLoading(false);
      setLoadingMore(false);
      setError(null);
      setLoadMoreError(null);
      setHasMore(false);
      setNextCursor(null);
      return;
    }

    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setLoadMoreError(null);

    try {
      const res = await fetcherRef.current({ cursor: undefined, limit });
      if (requestId !== requestIdRef.current) return;
      const data = Array.isArray(res?.data) ? res.data : [];
      const pagination = res?.pagination || {};
      const next = pagination.nextCursor ?? null;
      const more = Boolean(pagination.hasMore && next);
      cursorRef.current = next;
      hasMoreRef.current = more;
      setItems(data);
      setNextCursor(next);
      setHasMore(more);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setItems([]);
      setNextCursor(null);
      setHasMore(false);
      setError(err);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [enabled, limit]);

  useEffect(() => {
    loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadInitial, ...deps]);

  useEffect(
    () => () => {
      requestIdRef.current += 1;
    },
    []
  );

  const loadMore = useCallback(async () => {
    if (!enabled || loadingMoreRef.current || !hasMoreRef.current || !cursorRef.current) {
      return;
    }

    const requestId = requestIdRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const res = await fetcherRef.current({ cursor: cursorRef.current, limit });
      if (requestId !== requestIdRef.current) return;
      const data = Array.isArray(res?.data) ? res.data : [];
      const pagination = res?.pagination || {};
      const next = pagination.nextCursor ?? null;
      const more = Boolean(pagination.hasMore && next);
      cursorRef.current = next;
      hasMoreRef.current = more;
      setItems((prev) => mergeUniqueById(prev, data));
      setNextCursor(next);
      setHasMore(more);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setLoadMoreError(err);
    } finally {
      if (requestId === requestIdRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [enabled, limit]);

  return {
    items,
    setItems,
    loading,
    loadingMore,
    error,
    loadMoreError,
    hasMore,
    nextCursor,
    loadMore,
    reload: loadInitial,
  };
}
