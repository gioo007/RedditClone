import { useEffect, useRef } from 'react';

export default function InfiniteScrollFooter({
  hasMore,
  loading,
  loadingMore,
  loadMoreError,
  itemCount,
  onLoadMore,
  endLabel = "You've reached the end",
}) {
  const sentinelRef = useRef(null);

  useEffect(() => {
    if (!hasMore || loading || loadingMore || loadMoreError) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;

    const node = sentinelRef.current;
    if (!node) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: '240px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMoreError, onLoadMore]);

  if (loading) return null;

  return (
    <div className="pt-2">
      {hasMore && <div ref={sentinelRef} className="h-1 w-full" aria-hidden="true" />}

      {loadingMore && (
        <div
          className="flex items-center justify-center gap-2 py-4 text-xs font-semibold text-hive-muted"
          role="status"
          aria-live="polite"
        >
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-hive-border border-t-hive-honey"
            aria-hidden="true"
          />
          <span>Loading more…</span>
        </div>
      )}

      {!loadingMore && loadMoreError && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-red-200 bg-red-50/70 px-4 py-3 text-center text-xs dark:border-red-900/50 dark:bg-red-950/30">
          <p className="font-semibold text-red-700 dark:text-red-300">
            {loadMoreError.message || 'Could not load more items.'}
          </p>
          <button
            type="button"
            onClick={onLoadMore}
            className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
          >
            Retry
          </button>
        </div>
      )}

      {!loadingMore && !loadMoreError && hasMore && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            onClick={onLoadMore}
            className="rounded-full border border-hive-border bg-hive-surface px-5 py-2 text-xs font-bold text-hive-ink shadow-hive transition hover:border-hive-honey hover:text-hive-honey"
          >
            Load More
          </button>
        </div>
      )}

      {!hasMore && itemCount > 0 && (
        <p className="py-4 text-center text-xs font-medium text-hive-muted">{endLabel}</p>
      )}
    </div>
  );
}
