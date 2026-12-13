import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import HexAvatar from '../components/HexAvatar.jsx';
import {
  BookmarkIcon,
  CommentIcon,
  DownvoteIcon,
  ExternalLinkIcon,
  ShareIcon,
  SparkleIcon,
  TrashIcon,
  UpvoteIcon,
} from '../components/Icons.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { extractDomain, formatCompact, formatTimeAgo } from '../utils/formatters.js';

function buildCommentTree(flatList) {
  const map = new Map();
  const roots = [];
  flatList.forEach((c) => map.set(c._id, { ...c, replies: [] }));
  map.forEach((node) => {
    if (node.parentComment && map.has(node.parentComment)) {
      map.get(node.parentComment).replies.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function CommentNode({ comment, activeUser, onReply, onVote, onDelete }) {
  const [collapsed, setCollapsed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isOwner = activeUser?.username === comment.author?.username;

  async function submitReply(event) {
    event.preventDefault();
    if (!replyText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onReply(comment._id, replyText.trim());
      setReplyText('');
      setReplyOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={comment.depth > 0 ? 'mt-3 border-l-2 border-hive-border pl-3.5 sm:pl-4' : 'mt-4'}
    >
      <div className="flex items-start gap-2.5">
        <Link to={`/u/${comment.author.username}`} className="mt-0.5 shrink-0">
          <HexAvatar name={comment.author.username} src={comment.author.avatarUrl} size="xs" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Link
              to={`/u/${comment.author.username}`}
              className="font-bold text-hive-ink hover:text-hive-honey"
            >
              u/{comment.author.username}
            </Link>
            <span className="text-hive-muted">·</span>
            <time className="text-hive-muted" dateTime={comment.createdAt}>
              {formatTimeAgo(comment.createdAt)}
            </time>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-hive-muted hover:bg-hive-recessed hover:text-hive-ink"
            >
              {collapsed ? `[+${1 + comment.replies.length}]` : 'Hide'}
            </button>
          </div>

          {!collapsed && (
            <>
              <p className="mt-1.5 max-w-[68ch] whitespace-pre-wrap text-sm leading-relaxed text-hive-ink">
                {comment.content}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-hive-muted">
                <div className="inline-flex items-center gap-0.5 rounded-lg bg-hive-recessed/70 px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => onVote(comment._id, 1)}
                    aria-label="Upvote comment"
                    className={`rounded p-1 transition ${
                      comment.userVote === 1
                        ? 'text-hive-honey'
                        : 'text-hive-muted hover:text-hive-honey'
                    }`}
                  >
                    <UpvoteIcon className="h-3.5 w-3.5" filled={comment.userVote === 1} />
                  </button>
                  <span className="tabular-nums px-1 text-hive-ink">{comment.score}</span>
                  <button
                    type="button"
                    onClick={() => onVote(comment._id, -1)}
                    aria-label="Downvote comment"
                    className={`rounded p-1 transition ${
                      comment.userVote === -1
                        ? 'text-hive-ink'
                        : 'text-hive-muted hover:text-hive-ink'
                    }`}
                  >
                    <DownvoteIcon className="h-3.5 w-3.5" filled={comment.userVote === -1} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setReplyOpen((open) => !open)}
                  className="rounded-lg px-2 py-1 transition hover:bg-hive-recessed hover:text-hive-ink"
                >
                  Reply
                </button>

                {isOwner && (
                  <button
                    type="button"
                    onClick={() => onDelete(comment._id)}
                    className="rounded-lg px-2 py-1 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                  >
                    Delete
                  </button>
                )}
              </div>

              {replyOpen && (
                <form onSubmit={submitReply} className="mt-3 space-y-2">
                  <textarea
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to u/${comment.author.username}…`}
                    className="w-full rounded-xl border border-hive-border bg-hive-elevated p-3 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReplyOpen(false)}
                      className="rounded-full border border-hive-border px-3 py-1.5 text-xs font-bold text-hive-secondary hover:bg-hive-recessed"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!replyText.trim() || submitting}
                      className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                    >
                      {submitting ? 'Replying…' : 'Post Reply'}
                    </button>
                  </div>
                </form>
              )}

              {comment.replies.map((reply) => (
                <CommentNode
                  key={reply._id}
                  comment={reply}
                  activeUser={activeUser}
                  onReply={onReply}
                  onVote={onVote}
                  onDelete={onDelete}
                />
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PostDetailPage() {
  const { postId } = useParams();
  const navigate = useNavigate();
  const {
    posts,
    votePost,
    savedPostIds,
    toggleSavePost,
    summarizePost,
    deletePost,
    incrementPostComments,
    activeUser,
    pushToast,
  } = useHive();

  const postFromStore = posts.find((p) => p._id === postId);
  const [fetchedPost, setFetchedPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [summarizing, setSummarizing] = useState(false);

  const post = postFromStore || fetchedPost;

  const loadThread = useCallback(async () => {
    setLoading(true);
    try {
      const [postRes, commentsRes] = await Promise.all([
        socialService.getPost(postId).catch(() => null),
        socialService.getComments(postId).catch(() => ({ data: [] })),
      ]);
      if (postRes?.data) setFetchedPost(postRes.data);
      setComments(commentsRes?.data || []);
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  const commentTree = useMemo(() => buildCommentTree(comments), [comments]);

  async function handleAddComment(parentCommentId, text) {
    const res = await socialService.createComment(postId, {
      content: text,
      parentComment: parentCommentId || undefined,
    });
    setComments((prev) => [...prev, res.data]);
    incrementPostComments(postId, 1);
    pushToast(parentCommentId ? 'Reply posted' : 'Comment added');
  }

  async function handleTopCommentSubmit(event) {
    event.preventDefault();
    if (!commentText.trim() || postingComment) return;
    setPostingComment(true);
    try {
      await handleAddComment(null, commentText.trim());
      setCommentText('');
    } catch (err) {
      pushToast(err.message || 'Could not post comment', 'danger');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleCommentVote(commentId, requestedValue) {
    const existing = comments.find((c) => c._id === commentId);
    const nextValue = existing && existing.userVote === requestedValue ? 0 : requestedValue;
    try {
      const res = await socialService.voteComment(commentId, nextValue);
      const updated = res.data;
      setComments((prev) =>
        prev.map((c) =>
          c._id === commentId ? { ...c, score: updated.score, userVote: updated.userVote } : c
        )
      );
    } catch (err) {
      pushToast(err.message || 'Could not vote on comment', 'danger');
    }
  }

  async function handleCommentDelete(commentId) {
    try {
      await socialService.deleteComment(commentId);
      setComments((prev) => prev.filter((c) => c._id !== commentId));
      incrementPostComments(postId, -1);
      pushToast('Comment removed');
    } catch (err) {
      pushToast(err.message || 'Could not delete comment', 'danger');
    }
  }

  async function handleDeletePost() {
    await deletePost(post._id);
    navigate('/');
  }

  async function handleSummarize() {
    setSummarizing(true);
    try {
      await summarizePost(post._id);
    } catch (err) {
      pushToast(err.message || 'Could not summarize post', 'danger');
    } finally {
      setSummarizing(false);
    }
  }

  if (loading && !post) {
    return (
      <main className="mx-auto max-w-4xl">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-4 w-48 rounded bg-hive-recessed" />
          <div className="mt-3 h-7 w-4/5 rounded bg-hive-recessed" />
          <div className="mt-4 h-24 w-full rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (!post) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
          <h1 className="text-lg font-extrabold text-hive-ink">Thread not found</h1>
          <p className="mt-1 text-sm text-hive-muted">
            This post may have been deleted or moved out of the hive.
          </p>
          <Link
            to="/"
            className="mt-5 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
          >
            Back to Home Feed
          </Link>
        </div>
      </main>
    );
  }

  const isSaved = savedPostIds.includes(post._id);
  const isOwner = activeUser?.username === post.author?.username;

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center gap-2 text-xs font-semibold text-hive-muted">
        <Link to="/" className="hover:text-hive-honey">
          Home
        </Link>
        <span>/</span>
        <Link to={`/h/${post.community.name}`} className="hover:text-hive-honey">
          h/{post.community.name}
        </Link>
      </div>

      {/* Main Post Article */}
      <article className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-hive-muted">
          <Link
            to={`/h/${post.community.name}`}
            className="inline-flex items-center gap-2 font-bold text-hive-ink hover:text-hive-honey"
          >
            <HexAvatar name={post.community.name} size="sm" />
            <span>h/{post.community.name}</span>
          </Link>
          <span>·</span>
          <span>
            Posted by{' '}
            <Link
              to={`/u/${post.author.username}`}
              className="font-semibold text-hive-secondary hover:text-hive-honey"
            >
              u/{post.author.username}
            </Link>
          </span>
          <span>·</span>
          <time dateTime={post.createdAt}>{formatTimeAgo(post.createdAt)}</time>
        </div>

        <h1 className="mt-3 text-xl font-extrabold leading-snug tracking-tight text-hive-ink sm:text-2xl">
          {post.title}
        </h1>

        {post.type === 'link' && post.linkUrl && (
          <a
            href={post.linkUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-hive-border bg-hive-nectarSoft px-3.5 py-2 text-xs font-bold text-hive-honey transition hover:border-hive-honey"
          >
            <ExternalLinkIcon className="h-4 w-4" />
            <span>{extractDomain(post.linkUrl)}</span>
          </a>
        )}

        {post.type === 'image' && post.imageUrl && (
          <div className="mt-4 overflow-hidden rounded-xl border border-hive-border">
            <img
              src={post.imageUrl}
              alt={post.title}
              className="max-h-[540px] w-full object-contain bg-hive-recessed/40"
            />
          </div>
        )}

        {post.content && (
          <div className="mt-4 max-w-[70ch] whitespace-pre-wrap text-[15px] leading-relaxed text-hive-secondary">
            {post.content}
          </div>
        )}

        {post.aiSummary?.text && (
          <div className="mt-5 rounded-xl border border-hive-amber/35 bg-hive-nectarSoft p-4 text-sm">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-hive-honey">
              <SparkleIcon className="h-4 w-4" />
              <span>Nectar AI Summary</span>
            </div>
            <p className="text-hive-secondary">{post.aiSummary.text}</p>
          </div>
        )}

        {/* Action Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-hive-border pt-4 text-xs font-bold">
          <div className="inline-flex items-center gap-1 rounded-full border border-hive-border bg-hive-recessed/70 p-1">
            <button
              type="button"
              onClick={() => votePost(post._id, 1)}
              aria-label="Upvote post"
              className={`rounded-full p-1.5 transition ${
                post.userVote === 1
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:text-hive-honey'
              }`}
            >
              <UpvoteIcon className="h-4 w-4" filled={post.userVote === 1} />
            </button>
            <span className="tabular-nums px-1.5 text-hive-ink">{formatCompact(post.score)}</span>
            <button
              type="button"
              onClick={() => votePost(post._id, -1)}
              aria-label="Downvote post"
              className={`rounded-full p-1.5 transition ${
                post.userVote === -1
                  ? 'bg-hive-surface text-hive-ink'
                  : 'text-hive-muted hover:text-hive-ink'
              }`}
            >
              <DownvoteIcon className="h-4 w-4" filled={post.userVote === -1} />
            </button>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3 py-2 text-hive-secondary">
            <CommentIcon className="h-4 w-4" />
            <span className="tabular-nums">{comments.length} Comments</span>
          </span>

          <button
            type="button"
            onClick={handleSummarize}
            disabled={summarizing}
            className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3 py-2 text-hive-secondary transition hover:border-hive-honey hover:text-hive-honey"
          >
            <SparkleIcon className="h-4 w-4" />
            <span>{summarizing ? 'Summarizing…' : 'AI Summary'}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleSavePost(post._id)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 transition ${
              isSaved
                ? 'border-hive-honey/50 bg-hive-nectar text-hive-honey'
                : 'border-hive-border bg-hive-surface text-hive-secondary hover:bg-hive-recessed'
            }`}
          >
            <BookmarkIcon className="h-4 w-4" filled={isSaved} />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href).catch(() => {});
              pushToast('Thread link copied');
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3 py-2 text-hive-secondary transition hover:bg-hive-recessed"
          >
            <ShareIcon className="h-4 w-4" />
            <span>Share</span>
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={handleDeletePost}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-red-200 px-3 py-2 text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/40"
            >
              <TrashIcon className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </article>

      {/* Comment Composer & Thread */}
      <section className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
        <form onSubmit={handleTopCommentSubmit} className="space-y-3">
          <label htmlFor="new-comment" className="block text-sm font-bold text-hive-ink">
            Add to the discussion as{' '}
            <span className="text-hive-honey">u/{activeUser?.username}</span>
          </label>
          <textarea
            id="new-comment"
            rows={3}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Share your thoughts, feedback, or follow-up questions…"
            className="w-full rounded-xl border border-hive-border bg-hive-elevated p-3.5 text-sm text-hive-ink placeholder:text-hive-muted transition focus:border-hive-honey focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!commentText.trim() || postingComment}
              className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
            >
              {postingComment ? 'Posting…' : 'Post Comment'}
            </button>
          </div>
        </form>

        <div className="mt-6 border-t border-hive-border pt-2">
          {commentTree.length === 0 ? (
            <p className="py-8 text-center text-sm text-hive-muted">
              No comments yet — be the first to start the buzz.
            </p>
          ) : (
            commentTree.map((comment) => (
              <CommentNode
                key={comment._id}
                comment={comment}
                activeUser={activeUser}
                onReply={handleAddComment}
                onVote={handleCommentVote}
                onDelete={handleCommentDelete}
              />
            ))
          )}
        </div>
      </section>
    </main>
  );
}
