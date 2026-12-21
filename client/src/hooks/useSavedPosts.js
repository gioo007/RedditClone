import { useCallback, useEffect, useMemo } from 'react';
import { socialService } from '../api/socialService.js';
import { useHive } from '../context/HiveContext.jsx';
import { applyPostMutationToList } from '../utils/hiveHelpers.js';
import { useCursorPagination } from './useCursorPagination.js';

export function useSavedPosts({ enabled }) {
  const { isAuthenticated, saveChanges, subscribePostEvents } = useHive();

  const fetcher = useCallback(
    ({ cursor, limit }) => socialService.getSavedPosts({ limit, ...(cursor ? { cursor } : {}) }),
    []
  );
  const { items, setItems, ...page } = useCursorPagination({
    fetcher,
    enabled: enabled && isAuthenticated,
    limit: 20,
  });

  useEffect(
    () => subscribePostEvents((event) => setItems((prev) => applyPostMutationToList(prev, event))),
    [subscribePostEvents, setItems]
  );

  const posts = useMemo(
    () => items.filter((post) => saveChanges[post._id] !== false),
    [items, saveChanges]
  );

  return { ...page, posts };
}
