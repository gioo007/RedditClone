export function notificationText({ type, target, milestone, post }) {
  const where = post.communityName ? ` in h/${post.communityName}` : '';
  if (type === 'milestone') return `Your post reached ${milestone} upvotes${where}`;
  if (type === 'mention') return `mentioned you in a ${target}${where}`;
  return target === 'comment'
    ? `replied to your comment${where}`
    : `commented on your post${where}`;
}

export function notificationLink({ post, commentId }) {
  return `/post/${post._id}${commentId ? `#comment-${commentId}` : ''}`;
}

export function addNotification(feed, { notification, unreadCount }) {
  const others = feed.items.filter((item) => item._id !== notification._id);
  return { ...feed, items: [notification, ...others], unreadCount };
}

export function applyRead(feed, { id, unreadCount }) {
  return {
    ...feed,
    items: feed.items.map((item) =>
      id === null || item._id === id ? { ...item, read: true } : item
    ),
    unreadCount,
  };
}

export function mergeOlder(feed, res) {
  const known = new Set(feed.items.map((item) => item._id));
  return {
    ...feed,
    items: [...feed.items, ...(res?.data || []).filter((item) => !known.has(item._id))],
    nextCursor: res?.pagination?.nextCursor || null,
  };
}
