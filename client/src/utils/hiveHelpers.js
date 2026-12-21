export function isUserCommunityModerator(community, user) {
  if (!community || !user) return false;
  if (community.isModerator === true) return true;
  if (community.creator?._id && user._id && community.creator._id === user._id) return true;
  if (
    community.creator?.username &&
    user.username &&
    community.creator.username.toLowerCase() === user.username.toLowerCase()
  ) {
    return true;
  }
  return Boolean(
    community.moderators?.some(
      (mod) =>
        (mod._id && user._id && mod._id === user._id) ||
        (mod.username &&
          user.username &&
          mod.username.toLowerCase() === user.username.toLowerCase())
    )
  );
}

export function applyPostMutationToList(list, event) {
  if (!event) return list;
  switch (event.type) {
    case 'patched':
      return list.map((post) => (post._id === event.postId ? { ...post, ...event.patch } : post));
    case 'replaced':
      return list.map((post) => (post._id === event.postId ? { ...post, ...event.post } : post));
    case 'deleted':
    case 'removed':
      return list.filter((post) => post._id !== event.postId);
    case 'commentDelta':
      return list.map((post) =>
        post._id === event.postId
          ? { ...post, commentCount: Math.max(0, (post.commentCount || 0) + event.delta) }
          : post
      );
    case 'authorUpdated':
      return list.map((post) =>
        post.author?.username?.toLowerCase() === event.username?.toLowerCase()
          ? {
              ...post,
              author: {
                ...post.author,
                displayName: event.displayName,
                avatarUrl: event.avatarUrl,
              },
            }
          : post
      );
    default:
      return list;
  }
}

export function mergeSavedPostIds(loadedIds, changes) {
  const added = Object.keys(changes).filter((id) => changes[id] && !loadedIds.includes(id));
  return [...added, ...loadedIds.filter((id) => changes[id] !== false)];
}
