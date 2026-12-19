import { useState } from 'react';
import { countDescendants, formatRelativeTime } from '../../utils/commentTree.js';
import CommentForm from './CommentForm.jsx';

const MAX_VISUAL_INDENT = 6;
const MAX_COMMENT_DEPTH = 10;

export default function CommentItem({
  comment,
  currentUserId,
  isModerator = false,
  onReply,
  onEdit,
  onDelete,
  onRemove,
  onVote,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeReason, setRemoveReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const isUnavailable = comment.isDeleted || comment.isRemoved;
  const isAuthor =
    Boolean(currentUserId) &&
    !isUnavailable &&
    String(comment.author?._id) === String(currentUserId);
  const canReply = !isUnavailable && (comment.depth ?? 0) < MAX_COMMENT_DEPTH;
  const canModerate = isModerator && !comment.isRemoved && !comment.isDeleted;
  const hiddenCount = collapsed ? countDescendants(comment) : 0;

  async function handleVoteClick(targetValue) {
    if (isUnavailable) return;
    const nextValue = comment.userVote === targetValue ? 0 : targetValue;
    setActionError('');
    try {
      await onVote(comment._id, nextValue);
    } catch (err) {
      setActionError(err?.message || 'Failed to update vote');
    }
  }

  async function handleReplySubmit(content) {
    await onReply(comment._id, content);
    setReplying(false);
  }

  async function handleEditSubmit(content) {
    await onEdit(comment._id, content);
    setEditing(false);
  }

  async function handleConfirmDelete() {
    setBusy(true);
    setActionError('');
    try {
      await onDelete(comment._id);
      setConfirmDelete(false);
    } catch (err) {
      setActionError(err?.message || 'Failed to delete comment');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRemove(e) {
    e.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      await onRemove(comment._id, removeReason.trim() || undefined);
      setRemoving(false);
      setRemoveReason('');
    } catch (err) {
      setActionError(err?.message || 'Failed to remove comment');
    } finally {
      setBusy(false);
    }
  }

  const authorLabel = comment.isDeleted
    ? '[deleted]'
    : `u/${comment.author?.username || 'unknown'}`;
  const indentClass = comment.depth > 0 && comment.depth <= MAX_VISUAL_INDENT ? 'pl-4 sm:pl-5' : '';

  return (
    <div className={`relative ${indentClass}`}>
      <div className="flex gap-2">
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            title={collapsed ? 'Expand thread' : 'Collapse thread'}
            aria-label={collapsed ? 'Expand thread' : 'Collapse thread'}
            className="mt-1 flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold text-reddit-muted hover:bg-zinc-200 hover:text-reddit-ink"
          >
            {collapsed ? '+' : '−'}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse thread"
              className="group mt-1 flex w-3 flex-1 justify-center"
            >
              <span className="h-full w-0.5 bg-zinc-200 transition group-hover:bg-reddit-blue" />
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1 pb-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-reddit-muted">
            <span className={comment.isDeleted ? 'italic' : 'font-semibold text-reddit-ink'}>
              {authorLabel}
            </span>
            <span>•</span>
            <span>{formatRelativeTime(comment.createdAt)}</span>
            {comment.editedAt && !isUnavailable && <span className="italic">(edited)</span>}
            {collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="ml-1 text-reddit-blue hover:underline"
              >
                ({hiddenCount + 1} {hiddenCount === 0 ? 'comment' : 'comments'} hidden)
              </button>
            )}
          </div>

          {!collapsed && (
            <>
              {editing ? (
                <div className="mt-2">
                  <CommentForm
                    initialValue={comment.content}
                    submitLabel="Save"
                    autoFocus
                    onSubmit={handleEditSubmit}
                    onCancel={() => setEditing(false)}
                  />
                </div>
              ) : (
                <div className="mt-1 whitespace-pre-wrap break-words text-sm text-reddit-ink">
                  {comment.isDeleted && (
                    <span className="italic text-reddit-muted">[deleted]</span>
                  )}
                  {!comment.isDeleted && comment.isRemoved && (
                    <span className="italic text-reddit-muted">
                      [removed by moderator]
                      {comment.removedReason ? ` — ${comment.removedReason}` : ''}
                    </span>
                  )}
                  {!isUnavailable && comment.content}
                </div>
              )}

              {!editing && (
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs font-semibold text-reddit-muted">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isUnavailable}
                      onClick={() => handleVoteClick(1)}
                      aria-label="Upvote comment"
                      className={`rounded px-1 py-0.5 hover:bg-zinc-100 disabled:opacity-40 ${
                        comment.userVote === 1 ? 'text-reddit-orange' : 'text-reddit-muted'
                      }`}
                    >
                      ▲
                    </button>
                    <span
                      className={
                        comment.userVote === 1
                          ? 'text-reddit-orange'
                          : comment.userVote === -1
                            ? 'text-reddit-blue'
                            : 'text-reddit-ink'
                      }
                    >
                      {comment.score}
                    </span>
                    <button
                      type="button"
                      disabled={isUnavailable}
                      onClick={() => handleVoteClick(-1)}
                      aria-label="Downvote comment"
                      className={`rounded px-1 py-0.5 hover:bg-zinc-100 disabled:opacity-40 ${
                        comment.userVote === -1 ? 'text-reddit-blue' : 'text-reddit-muted'
                      }`}
                    >
                      ▼
                    </button>
                  </div>

                  {canReply && (
                    <button
                      type="button"
                      onClick={() => setReplying((prev) => !prev)}
                      className="rounded px-1.5 py-0.5 hover:bg-zinc-100 hover:text-reddit-ink"
                    >
                      Reply
                    </button>
                  )}

                  {isAuthor && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="rounded px-1.5 py-0.5 hover:bg-zinc-100 hover:text-reddit-ink"
                    >
                      Edit
                    </button>
                  )}

                  {isAuthor && !confirmDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="rounded px-1.5 py-0.5 hover:bg-red-50 hover:text-red-600"
                    >
                      Delete
                    </button>
                  )}

                  {isAuthor && confirmDelete && (
                    <span className="flex items-center gap-1.5 text-red-600">
                      Delete?
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleConfirmDelete}
                        className="underline hover:text-red-800"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDelete(false)}
                        className="text-reddit-muted underline hover:text-reddit-ink"
                      >
                        No
                      </button>
                    </span>
                  )}

                  {canModerate && (
                    <button
                      type="button"
                      onClick={() => setRemoving((prev) => !prev)}
                      className="rounded px-1.5 py-0.5 text-amber-700 hover:bg-amber-50"
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}

              {actionError && <p className="mt-1 text-xs text-red-600">{actionError}</p>}

              {removing && (
                <form onSubmit={handleConfirmRemove} className="mt-2 flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={removeReason}
                    onChange={(e) => setRemoveReason(e.target.value)}
                    maxLength={300}
                    placeholder="Optional removal reason..."
                    className="min-w-[200px] flex-1 rounded border border-reddit-border px-2.5 py-1 text-xs focus:border-reddit-blue focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-full bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    Confirm Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRemoving(false);
                      setRemoveReason('');
                    }}
                    className="rounded-full px-2.5 py-1 text-xs text-reddit-muted hover:bg-zinc-100"
                  >
                    Cancel
                  </button>
                </form>
              )}

              {replying && (
                <div className="mt-2">
                  <CommentForm
                    placeholder={`Reply to ${authorLabel}...`}
                    submitLabel="Reply"
                    autoFocus
                    onSubmit={handleReplySubmit}
                    onCancel={() => setReplying(false)}
                  />
                </div>
              )}

              {comment.children?.length > 0 && (
                <div className="mt-2">
                  {comment.children.map((child) => (
                    <CommentItem
                      key={child._id}
                      comment={child}
                      currentUserId={currentUserId}
                      isModerator={isModerator}
                      onReply={onReply}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onRemove={onRemove}
                      onVote={onVote}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
