/**
 * Convert a flat list of comments (with `parentComment` references) into a nested tree.
 * Preserves the server-provided ordering among siblings.
 */
export function buildCommentTree(flatComments = []) {
  const byId = new Map();
  const roots = [];

  for (const comment of flatComments) {
    byId.set(String(comment._id), { ...comment, children: [] });
  }

  for (const comment of flatComments) {
    const node = byId.get(String(comment._id));
    const parentId = comment.parentComment ? String(comment.parentComment) : null;
    if (parentId && byId.has(parentId)) {
      byId.get(parentId).children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

export function countDescendants(node) {
  if (!node?.children?.length) return 0;
  let total = 0;
  for (const child of node.children) {
    total += 1 + countDescendants(child);
  }
  return total;
}

export function formatRelativeTime(isoDate) {
  if (!isoDate) return '';
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) return '';

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return 'just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
