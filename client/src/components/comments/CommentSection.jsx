import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { buildCommentTree } from '../../utils/commentTree.js';
import CommentForm from './CommentForm.jsx';
import CommentItem from './CommentItem.jsx';

export default function CommentSection({ postId, isModerator = false }) {
  const { user, isAuthenticated } = useAuth();
  const [comments, setComments] = useState([]);
  const [sort, setSort] = useState('top');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchComments = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const res = await api.comments.listByPost(postId, { sort }, { signal });
        setComments(res.data || []);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Failed to load comments');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [postId, sort]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchComments(controller.signal);
    return () => controller.abort();
  }, [fetchComments]);

  const tree = useMemo(() => buildCommentTree(comments), [comments]);

  async function handleCreateTopLevel(content) {
    const res = await api.comments.create(postId, { content, parentCommentId: null });
    setComments((prev) => [res.data, ...prev]);
  }

  async function handleReply(parentCommentId, content) {
    const res = await api.comments.create(postId, { content, parentCommentId });
    setComments((prev) => [...prev, res.data]);
  }

  async function handleEdit(commentId, content) {
    const res = await api.comments.update(commentId, content);
    setComments((prev) => prev.map((c) => (c._id === commentId ? res.data : c)));
  }

  async function handleDelete(commentId) {
    const res = await api.comments.removeOwn(commentId);
    setComments((prev) => prev.map((c) => (c._id === commentId ? res.data : c)));
  }

  async function handleRemove(commentId, reason) {
    const res = await api.comments.moderatorRemove(commentId, reason);
    setComments((prev) => prev.map((c) => (c._id === commentId ? res.data : c)));
  }

  async function handleVote(commentId, nextValue) {
    const previous = comments;
    setComments((prev) =>
      prev.map((c) => {
        if (c._id !== commentId) return c;
        const delta = nextValue - (c.userVote || 0);
        return { ...c, score: c.score + delta, userVote: nextValue };
      })
    );

    try {
      const res = await api.comments.vote(commentId, nextValue);
      setComments((prev) =>
        prev.map((c) =>
          c._id === commentId
            ? {
                ...c,
                score: res.data.score,
                upvoteCount: res.data.upvoteCount,
                downvoteCount: res.data.downvoteCount,
                userVote: res.data.userVote,
              }
            : c
        )
      );
    } catch (err) {
      setComments(previous);
      throw err;
    }
  }

  return (
    <section className="rounded border border-reddit-border bg-reddit-surface p-4">
      <div className="mb-4">
        {isAuthenticated ? (
          <CommentForm placeholder="Add a comment..." onSubmit={handleCreateTopLevel} />
        ) : (
          <div className="rounded border border-dashed border-reddit-border bg-zinc-50 p-3 text-center text-xs text-reddit-muted">
            Log in to leave a comment or vote on replies.
          </div>
        )}
      </div>

      <div className="mb-3 flex items-center justify-between border-b border-reddit-border pb-2">
        <span className="text-xs font-bold text-reddit-ink">
          {comments.filter((c) => !c.isDeleted && !c.isRemoved).length} Comments
        </span>
        <label className="flex items-center gap-1.5 text-xs text-reddit-muted">
          Sort by:
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded border border-reddit-border bg-white px-2 py-0.5 text-xs font-semibold text-reddit-blue focus:outline-none"
          >
            <option value="top">Top</option>
            <option value="new">New</option>
          </select>
        </label>
      </div>

      {loading && <p className="py-6 text-center text-xs text-reddit-muted">Loading comments...</p>}

      {!loading && error && (
        <div className="rounded bg-red-50 p-3 text-xs text-red-700">
          {error}{' '}
          <button type="button" onClick={() => fetchComments()} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      {!loading && !error && tree.length === 0 && (
        <p className="py-6 text-center text-xs text-reddit-muted">
          No comments yet. Be the first to share what you think!
        </p>
      )}

      {!loading && !error && tree.length > 0 && (
        <div className="space-y-1">
          {tree.map((comment) => (
            <CommentItem
              key={comment._id}
              comment={comment}
              currentUserId={user?._id || null}
              isModerator={isModerator}
              onReply={handleReply}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onRemove={handleRemove}
              onVote={handleVote}
            />
          ))}
        </div>
      )}
    </section>
  );
}
