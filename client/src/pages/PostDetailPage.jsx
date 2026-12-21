import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import EditPostModal from '../components/EditPostModal.jsx';
import HexAvatar from '../components/HexAvatar.jsx';
import Markdown, { MarkdownHint } from '../components/Markdown.jsx';
import {
  AlertCircleIcon,
  BookmarkIcon,
  CommentIcon,
  DownvoteIcon,
  EditIcon,
  ExternalLinkIcon,
  ShareIcon,
  ShieldIcon,
  SparkleIcon,
  TrashIcon,
  UpvoteIcon,
} from '../components/Icons.jsx';
import ModRemoveModal from '../components/ModRemoveModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { buildCommentTree, countDescendants } from '../utils/commentTree.js';
import { extractDomain, formatCompact, formatTimeAgo } from '../utils/formatters.js';
import { isUserCommunityModerator } from '../utils/hiveHelpers.js';
import { resolveImageUrl } from '../utils/imageUpload.js';
import { createVoteQueueManager } from '../utils/voteQueue.js';

const MAX_COMMENT_DEPTH = 10;
const MAX_MOBILE_VISUAL_INDENT = 4;
const MAX_VISUAL_INDENT = 6;

function CommentNode({
  comment,
  activeUser,
  isAuthenticated,
  isModerator,
  isActivePost = true,
  onReply,
  onEdit,
  onVote,
  onDelete,
  onModRemoveRequest,
  onReplyError,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(comment.content || '');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  const isDeletedOrRemoved = Boolean(comment.isDeleted || comment.isRemoved);
  const isOwner = Boolean(
    !isDeletedOrRemoved &&
    activeUser &&
    ((activeUser._id &&
      comment.author?._id &&
      String(activeUser._id) === String(comment.author._id)) ||
      (activeUser.username &&
        comment.author?.username &&
        activeUser.username.toLowerCase() === comment.author.username.toLowerCase()))
  );
  const canReply =
    isAuthenticated &&
    isActivePost &&
    !isDeletedOrRemoved &&
    (comment.depth ?? 0) < MAX_COMMENT_DEPTH;
  const hiddenCount = collapsed ? countDescendants(comment) : 0;
  const authorUsername = comment.author?.username || '[deleted]';

  async function submitReply(event) {
    event.preventDefault();
    if (!replyText.trim() || submittingReply) return;
    setSubmittingReply(true);
    try {
      await onReply(comment._id, replyText.trim());
      setReplyText('');
      setReplyOpen(false);
    } catch (err) {
      onReplyError?.(err?.message || 'Could not post reply.');
    } finally {
      setSubmittingReply(false);
    }
  }

  async function submitEdit(event) {
    event.preventDefault();
    const trimmed = editText.trim();
    if (!trimmed || savingEdit) {
      setEditError('Comment cannot be empty.');
      return;
    }
    setEditError('');
    setSavingEdit(true);
    try {
      await onEdit(comment._id, trimmed);
      setEditing(false);
    } catch (err) {
      setEditError(err?.message || 'Could not update comment.');
    } finally {
      setSavingEdit(false);
    }
  }

  function startEditing() {
    setEditText(comment.content || '');
    setEditError('');
    setEditing(true);
    setReplyOpen(false);
  }

  const indentClass =
    comment.depth > 0 && comment.depth <= MAX_MOBILE_VISUAL_INDENT
      ? 'mt-3 border-l-2 border-hive-border pl-2.5 sm:pl-4'
      : comment.depth > MAX_MOBILE_VISUAL_INDENT && comment.depth <= MAX_VISUAL_INDENT
        ? 'mt-3 border-l-2 border-hive-border pl-1 sm:pl-4'
        : comment.depth > MAX_VISUAL_INDENT
          ? 'mt-3 border-l-2 border-hive-border pl-1 sm:pl-2'
          : 'mt-4';

  return (
    <div id={`comment-${comment._id}`} className={`rounded-lg ${indentClass}`}>
      <div className="flex items-start gap-2.5">
        {isDeletedOrRemoved ? (
          <div className="mt-0.5 shrink-0 opacity-60">
            <HexAvatar name="?" size="xs" />
          </div>
        ) : (
          <Link to={`/u/${authorUsername}`} className="mt-0.5 shrink-0">
            <HexAvatar name={authorUsername} src={comment.author?.avatarUrl} size="xs" />
          </Link>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {isDeletedOrRemoved ? (
              <span className="font-bold text-hive-muted">
                {comment.isRemoved ? '[removed]' : '[deleted]'}
              </span>
            ) : (
              <Link
                to={`/u/${authorUsername}`}
                className="font-bold text-hive-ink hover:text-hive-honey"
              >
                u/{authorUsername}
              </Link>
            )}
            <span className="text-hive-muted">·</span>
            <time className="text-hive-muted" dateTime={comment.createdAt}>
              {formatTimeAgo(comment.createdAt)}
            </time>
            {comment.editedAt && !isDeletedOrRemoved && (
              <span
                className="text-[11px] italic text-hive-muted"
                title={`Edited ${new Date(comment.editedAt).toLocaleString()}`}
              >
                (edited)
              </span>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-hive-muted hover:bg-hive-recessed hover:text-hive-ink"
            >
              {collapsed ? `[+${1 + hiddenCount}]` : 'Hide'}
            </button>
          </div>

          {!collapsed && (
            <>
              {editing ? (
                <form onSubmit={submitEdit} className="mt-2 space-y-2">
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full rounded-xl border border-hive-border bg-hive-elevated p-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                  />
                  {editError && (
                    <p role="alert" className="text-xs font-semibold text-red-600">
                      {editError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setEditText(comment.content || '');
                        setEditError('');
                      }}
                      disabled={savingEdit}
                      className="rounded-full border border-hive-border px-3 py-1.5 text-xs font-bold text-hive-secondary hover:bg-hive-recessed disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!editText.trim() || savingEdit}
                      className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                    >
                      {savingEdit ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </form>
              ) : isDeletedOrRemoved ? (
                <div className="mt-1.5 space-y-1">
                  <p className="text-sm italic text-hive-muted">
                    {comment.isRemoved ? '[removed by moderator]' : '[deleted]'}
                  </p>
                  {comment.isRemoved && comment.removedReason && (
                    <p className="inline-flex items-center gap-1 rounded-lg border border-red-200/80 bg-red-50/70 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                      <ShieldIcon className="h-3 w-3 shrink-0" />
                      <span>Reason: {comment.removedReason}</span>
                    </p>
                  )}
                </div>
              ) : (
                <Markdown
                  text={comment.content}
                  className="mt-1.5 max-w-[68ch] text-sm leading-relaxed text-hive-ink"
                />
              )}

              {!isDeletedOrRemoved && !editing && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-hive-muted">
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-hive-recessed/70 px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() => onVote(comment._id, 1)}
                      aria-label="Upvote comment"
                      aria-pressed={comment.userVote === 1}
                      className={`rounded p-1 transition ${
                        comment.userVote === 1
                          ? 'text-hive-honey'
                          : 'text-hive-muted hover:text-hive-honey'
                      }`}
                    >
                      <UpvoteIcon className="h-3.5 w-3.5" filled={comment.userVote === 1} />
                    </button>
                    <span
                      className={`tabular-nums px-1 ${
                        comment.userVote === 1
                          ? 'text-hive-honey'
                          : comment.userVote === -1
                            ? 'text-hive-downvote'
                            : 'text-hive-ink'
                      }`}
                    >
                      {comment.score}
                    </span>
                    <button
                      type="button"
                      onClick={() => onVote(comment._id, -1)}
                      aria-label="Downvote comment"
                      aria-pressed={comment.userVote === -1}
                      className={`rounded p-1 transition ${
                        comment.userVote === -1
                          ? 'text-hive-downvote'
                          : 'text-hive-muted hover:text-hive-downvote'
                      }`}
                    >
                      <DownvoteIcon className="h-3.5 w-3.5" filled={comment.userVote === -1} />
                    </button>
                  </div>

                  {canReply && (
                    <button
                      type="button"
                      onClick={() => setReplyOpen((open) => !open)}
                      className="rounded-lg px-2 py-1 transition hover:bg-hive-recessed hover:text-hive-ink"
                    >
                      Reply
                    </button>
                  )}

                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={startEditing}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-hive-recessed hover:text-hive-ink"
                      >
                        <EditIcon className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(comment._id)}
                        className="rounded-lg px-2 py-1 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        Delete
                      </button>
                    </>
                  )}

                  {isModerator && (
                    <button
                      type="button"
                      onClick={() => onModRemoveRequest(comment)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-amber-700 transition hover:bg-red-50 hover:text-red-600 dark:text-amber-400 dark:hover:bg-red-950/40"
                    >
                      <ShieldIcon className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              )}

              {replyOpen && canReply && (
                <form onSubmit={submitReply} className="mt-3 space-y-2">
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to u/${authorUsername}…`}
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
                      disabled={!replyText.trim() || submittingReply}
                      className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                    >
                      {submittingReply ? 'Replying…' : 'Post Reply'}
                    </button>
                  </div>
                </form>
              )}

              {comment.children?.map((reply) => (
                <CommentNode
                  key={reply._id}
                  comment={reply}
                  activeUser={activeUser}
                  isAuthenticated={isAuthenticated}
                  isModerator={isModerator}
                  isActivePost={isActivePost}
                  onReply={onReply}
                  onEdit={onEdit}
                  onVote={onVote}
                  onDelete={onDelete}
                  onModRemoveRequest={onModRemoveRequest}
                  onReplyError={onReplyError}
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
  const { isLoading: authLoading, setUser } = useAuth();
  const {
    communities,
    votePost,
    savedPostIds,
    toggleSavePost,
    summarizePost,
    deletePost,
    moderatorRemovePost,
    incrementPostComments,
    subscribePostEvents,
    activeUser,
    isAuthenticated,
    pushToast,
  } = useHive();

  const [post, setPost] = useState(null);
  const [communityDetail, setCommunityDetail] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentsLoadedFor, setCommentsLoadedFor] = useState(null);
  const [commentSort, setCommentSort] = useState('top');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [commentsError, setCommentsError] = useState(null);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [editPostOpen, setEditPostOpen] = useState(false);
  const [modRemovePostOpen, setModRemovePostOpen] = useState(false);
  const [modRemoveCommentTarget, setModRemoveCommentTarget] = useState(null);
  const threadRequestIdRef = useRef(0);

  const loadComments = useCallback(
    async (signal) => {
      setCommentsError(null);
      try {
        const commentsRes = await socialService.getComments(
          postId,
          { sort: commentSort },
          { signal }
        );
        if (!signal?.aborted) {
          setComments(commentsRes?.data || []);
          setCommentsLoadedFor(postId);
        }
      } catch (commErr) {
        if (commErr?.name !== 'AbortError' && !signal?.aborted) {
          setComments([]);
          setCommentsError(commErr);
        }
      }
    },
    [postId, commentSort]
  );

  const loadThread = useCallback(async () => {
    const requestId = ++threadRequestIdRef.current;
    setLoading(true);
    setLoadError(null);
    setPost(null);
    setComments([]);
    setCommentsLoadedFor(null);
    try {
      const postRes = await socialService.getPost(postId);
      if (threadRequestIdRef.current === requestId) {
        setPost(postRes?.data || null);
      }
    } catch (err) {
      if (threadRequestIdRef.current === requestId) {
        setPost(null);
        setLoadError(err);
      }
    } finally {
      if (threadRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [postId]);

  useEffect(() => {
    if (authLoading) return undefined;
    loadThread();
    return () => {
      threadRequestIdRef.current += 1;
    };
  }, [loadThread, authLoading, isAuthenticated]);

  useEffect(() => {
    if (authLoading) return undefined;
    const controller = new AbortController();
    loadComments(controller.signal);
    return () => controller.abort();
  }, [loadComments, authLoading, isAuthenticated]);

  const { hash, key: locationKey } = useLocation();
  const jumpedRef = useRef(null);
  const refetchedRef = useRef(null);
  useEffect(() => {
    if (!hash.startsWith('#comment-') || jumpedRef.current === locationKey) return;
    if (post?._id !== postId || commentsLoadedFor !== postId) return;

    const element = document.getElementById(hash.slice(1));
    if (element) {
      jumpedRef.current = locationKey;
      element.scrollIntoView({ block: 'center' });
      element.animate(
        [{ backgroundColor: 'rgba(245, 158, 11, 0.25)' }, { backgroundColor: 'transparent' }],
        { duration: 2500 }
      );
    } else if (refetchedRef.current !== locationKey) {
      refetchedRef.current = locationKey;
      loadComments();
    }
  }, [hash, locationKey, post?._id, postId, comments, commentsLoadedFor, loadComments]);

  // Fetch CommunityDetail to accurately determine moderator permissions
  useEffect(() => {
    const communityName = post?.community?.name;
    setCommunityDetail(null);
    if (!communityName) return undefined;
    let cancelled = false;
    socialService
      .getCommunity(communityName)
      .then((res) => {
        if (!cancelled && res?.data) {
          setCommunityDetail(res.data);
        }
      })
      .catch(() => {
        // Fallback to communities store if detail fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [post?.community?.name, isAuthenticated]);

  // Sync post mutations (votes, edits, summaries, mod removal) into local post state
  useEffect(() => {
    return subscribePostEvents((event) => {
      if (!event || event.postId !== postId) return;
      if (event.type === 'patched') {
        setPost((prev) => (prev ? { ...prev, ...event.patch } : prev));
      } else if (event.type === 'replaced') {
        setPost((prev) => (prev ? { ...prev, ...event.post } : event.post));
      } else if (event.type === 'removed') {
        setPost((prev) =>
          prev
            ? {
                ...prev,
                ...(event.post || {}),
                isRemoved: true,
              }
            : prev
        );
      } else if (event.type === 'commentDelta') {
        setPost((prev) =>
          prev
            ? { ...prev, commentCount: Math.max(0, (prev.commentCount || 0) + event.delta) }
            : prev
        );
      }
    });
  }, [postId, subscribePostEvents]);

  const commentTree = useMemo(() => buildCommentTree(comments), [comments]);
  const activeCommentCount = useMemo(
    () => comments.filter((c) => !c.isDeleted && !c.isRemoved).length,
    [comments]
  );

  const postCommunityName = (post?.community?.name || '').toLowerCase();
  const matchedCommunity =
    (communityDetail?.name?.toLowerCase() === postCommunityName ? communityDetail : null) ||
    communities.find((c) => c.name.toLowerCase() === postCommunityName);
  const isModerator = isUserCommunityModerator(matchedCommunity, activeUser);

  async function handleAddComment(parentCommentId, text) {
    if (!isAuthenticated) {
      pushToast('Sign in to comment', 'danger');
      return;
    }
    const res = await socialService.createComment(postId, {
      content: text,
      parentCommentId: parentCommentId || null,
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

  async function handleCommentEdit(commentId, nextContent) {
    try {
      const res = await socialService.updateComment(commentId, nextContent);
      const updated = res.data;
      setComments((prev) => prev.map((c) => (c._id === commentId ? { ...c, ...updated } : c)));
      pushToast('Comment updated');
    } catch (err) {
      pushToast(err.message || 'Could not update comment', 'danger');
      throw err;
    }
  }

  const activeUserIdRef = useRef(activeUser?._id || null);
  activeUserIdRef.current = activeUser?._id || null;

  const commentVoteQueueRef = useRef(null);
  if (!commentVoteQueueRef.current) {
    commentVoteQueueRef.current = createVoteQueueManager({
      sendVote: async (commentId, value) => {
        const res = await socialService.voteComment(commentId, value);
        return res.data;
      },
      onOptimistic: ({ targetId, userVote, score }) => {
        setComments((prev) =>
          prev.map((c) =>
            c._id === targetId
              ? { ...c, userVote, ...(typeof score === 'number' ? { score } : {}) }
              : c
          )
        );
      },
      onConfirmed: ({ targetId, data, voteDelta, optimisticVote, optimisticScore, meta }) => {
        setComments((prev) =>
          prev.map((c) =>
            c._id === targetId
              ? {
                  ...c,
                  score: optimisticScore,
                  upvoteCount: data?.upvoteCount ?? c.upvoteCount,
                  downvoteCount: data?.downvoteCount ?? c.downvoteCount,
                  userVote: optimisticVote,
                }
              : c
          )
        );
        if (
          voteDelta !== 0 &&
          meta?.authorId &&
          activeUserIdRef.current &&
          String(meta.authorId) === String(activeUserIdRef.current)
        ) {
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  karma: {
                    post: prev.karma?.post || 0,
                    comment: (prev.karma?.comment || 0) + voteDelta,
                  },
                }
              : prev
          );
        }
      },
      onError: ({ targetId, err, confirmedVote, confirmedScore }) => {
        setComments((prev) =>
          prev.map((c) =>
            c._id === targetId
              ? {
                  ...c,
                  userVote: confirmedVote,
                  ...(typeof confirmedScore === 'number' ? { score: confirmedScore } : {}),
                }
              : c
          )
        );
        pushToast(err?.message || 'Could not vote on comment', 'danger');
      },
    });
  }

  useEffect(() => {
    commentVoteQueueRef.current?.reset();
  }, [postId, isAuthenticated]);

  async function handleCommentVote(commentId, requestedValue) {
    if (!isAuthenticated) {
      pushToast('Sign in to vote on comments', 'danger');
      return;
    }
    const existing = comments.find((c) => c._id === commentId);
    await commentVoteQueueRef.current.submit({
      targetId: commentId,
      requestedValue,
      currentVote: existing?.userVote || 0,
      currentScore: existing?.score ?? 0,
      meta: existing?.author?._id ? { authorId: existing.author._id } : null,
    });
  }

  async function handleCommentDelete(commentId) {
    try {
      const res = await socialService.deleteComment(commentId);
      const updated = res?.data;
      setComments((prev) =>
        prev.map((c) =>
          c._id === commentId
            ? {
                ...c,
                ...(updated && typeof updated === 'object' ? updated : {}),
                isDeleted: true,
                content: '[deleted]',
                author: updated?.author || {
                  _id: '000000000000000000000000',
                  username: '[deleted]',
                  displayName: '[deleted]',
                  avatarUrl: '',
                },
              }
            : c
        )
      );
      incrementPostComments(postId, -1);
      pushToast('Comment deleted');
    } catch (err) {
      pushToast(err.message || 'Could not delete comment', 'danger');
    }
  }

  async function handleModRemoveComment(commentId, reason) {
    const res = await socialService.moderatorRemoveComment(commentId, reason);
    const updated = res?.data;
    setComments((prev) =>
      prev.map((c) =>
        c._id === commentId
          ? {
              ...c,
              ...(updated && typeof updated === 'object' ? updated : {}),
              isRemoved: true,
              content: '[removed by moderator]',
              removedReason: updated?.removedReason ?? reason ?? null,
            }
          : c
      )
    );
    incrementPostComments(postId, -1);
    pushToast('Comment removed by moderator');
  }

  async function handleDeletePost() {
    const deleted = await deletePost(post._id);
    if (deleted) {
      navigate('/');
    }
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

  if ((loading || authLoading) && !post) {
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

  if (loadError && loadError.statusCode !== 404) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-red-200 bg-hive-surface p-10 text-center shadow-hive dark:border-red-900/50">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircleIcon className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-lg font-extrabold text-hive-ink">Unable to load thread</h1>
          <p className="mt-1 text-sm text-hive-muted">
            {loadError.message || 'Check your connection or API server and try again.'}
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <button
              type="button"
              onClick={loadThread}
              className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
            >
              Retry
            </button>
            <Link
              to="/"
              className="rounded-full border border-hive-border px-5 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
            >
              Back to Home
            </Link>
          </div>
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
  const isOwner = Boolean(
    activeUser?.username &&
    post.author?.username &&
    activeUser.username.toLowerCase() === post.author.username.toLowerCase()
  );
  const isActivePost = !post.isDeleted && !post.isRemoved;

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center gap-2 text-xs font-semibold text-hive-muted">
        <Link to="/" className="hover:text-hive-honey">
          Home
        </Link>
        <span>/</span>
        <Link to={`/h/${post.community?.name || ''}`} className="hover:text-hive-honey">
          h/{post.community?.name}
        </Link>
      </div>

      {/* Main Post Article */}
      <article className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-hive-muted">
          <Link
            to={`/h/${post.community?.name || ''}`}
            className="inline-flex items-center gap-2 font-bold text-hive-ink hover:text-hive-honey"
          >
            <HexAvatar name={post.community?.name || 'H'} src={post.community?.iconUrl} size="sm" />
            <span>h/{post.community?.name}</span>
          </Link>
          <span>·</span>
          <span>
            Posted by{' '}
            <Link
              to={`/u/${post.author?.username || ''}`}
              className="font-semibold text-hive-secondary hover:text-hive-honey"
            >
              u/{post.author?.username || 'unknown'}
            </Link>
          </span>
          <span>·</span>
          <time dateTime={post.createdAt}>{formatTimeAgo(post.createdAt)}</time>
          {post.editedAt && isActivePost && (
            <span
              className="text-[11px] italic text-hive-muted"
              title={`Edited ${new Date(post.editedAt).toLocaleString()}`}
            >
              (edited)
            </span>
          )}
        </div>

        <h1 className="mt-3 text-xl font-extrabold leading-snug tracking-tight text-hive-ink sm:text-2xl">
          {post.title}
        </h1>

        {post.isRemoved && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/80 p-3.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-300">
            <ShieldIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">This post was removed by a community moderator.</p>
              {post.removedReason && <p className="mt-0.5">Reason: {post.removedReason}</p>}
            </div>
          </div>
        )}

        {post.isDeleted && !post.isRemoved && (
          <div className="mt-4 rounded-xl border border-hive-border bg-hive-recessed/60 p-3.5 text-xs italic text-hive-muted">
            This post was deleted by its author.
          </div>
        )}

        {isActivePost && post.type === 'link' && post.linkUrl && (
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

        {isActivePost && post.type === 'image' && post.imageUrl && (
          <div className="mt-4 overflow-hidden rounded-xl border border-hive-border">
            <img
              src={resolveImageUrl(post.imageUrl)}
              alt={post.title}
              className="max-h-[540px] w-full bg-hive-recessed/40 object-contain"
            />
          </div>
        )}

        {isActivePost && post.content && (
          <Markdown
            text={post.content}
            className="mt-4 max-w-[70ch] text-[15px] leading-relaxed text-hive-secondary"
          />
        )}

        {isActivePost && post.aiSummary?.text && (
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
              disabled={!isActivePost}
              onClick={() => {
                if (!isActivePost) return;
                votePost(post._id, 1, post.userVote || 0, post.score ?? 0, post.author?._id);
              }}
              aria-label="Upvote post"
              aria-pressed={post.userVote === 1}
              className={`rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                post.userVote === 1
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'text-hive-muted hover:text-hive-honey'
              }`}
            >
              <UpvoteIcon className="h-4 w-4" filled={post.userVote === 1} />
            </button>
            <span
              className={`tabular-nums px-1.5 ${
                post.userVote === 1
                  ? 'text-hive-honey'
                  : post.userVote === -1
                    ? 'text-hive-downvote'
                    : 'text-hive-ink'
              }`}
            >
              {formatCompact(post.score)}
            </span>
            <button
              type="button"
              disabled={!isActivePost}
              onClick={() => {
                if (!isActivePost) return;
                votePost(post._id, -1, post.userVote || 0, post.score ?? 0, post.author?._id);
              }}
              aria-label="Downvote post"
              aria-pressed={post.userVote === -1}
              className={`rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                post.userVote === -1
                  ? 'bg-hive-downvoteSoft text-hive-downvote'
                  : 'text-hive-muted hover:text-hive-downvote'
              }`}
            >
              <DownvoteIcon className="h-4 w-4" filled={post.userVote === -1} />
            </button>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3 py-2 text-hive-secondary">
            <CommentIcon className="h-4 w-4" />
            <span className="tabular-nums">{activeCommentCount} Comments</span>
          </span>

          {isActivePost && !post.aiSummary?.text && (
            <button
              type="button"
              onClick={handleSummarize}
              disabled={summarizing}
              className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-3 py-2 text-hive-secondary transition hover:border-hive-honey hover:text-hive-honey"
            >
              <SparkleIcon className="h-4 w-4" />
              <span>{summarizing ? 'Summarizing…' : 'AI Summary'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!isActivePost}
            onClick={() => {
              if (!isActivePost) return;
              toggleSavePost(post._id);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 transition disabled:cursor-not-allowed disabled:opacity-50 ${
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

          {(isOwner || isModerator) && isActivePost && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {isOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditPostOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-hive-border px-3 py-2 text-hive-ink transition hover:border-hive-honey hover:text-hive-honey"
                  >
                    <EditIcon className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDeletePost}
                    className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-3 py-2 text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/40"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </>
              )}

              {isModerator && (
                <button
                  type="button"
                  onClick={() => setModRemovePostOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50/70 px-3 py-2 text-amber-800 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-red-950/40"
                >
                  <ShieldIcon className="h-3.5 w-3.5" />
                  <span>Remove (Mod)</span>
                </button>
              )}
            </div>
          )}
        </div>
      </article>

      {/* Comment Composer & Thread */}
      <section className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
        {isAuthenticated ? (
          isActivePost ? (
            <form onSubmit={handleTopCommentSubmit} className="space-y-3">
              <label htmlFor="new-comment" className="block text-sm font-bold text-hive-ink">
                Add to the discussion as{' '}
                <span className="text-hive-honey">u/{activeUser?.username}</span>
              </label>
              <textarea
                id="new-comment"
                rows={3}
                maxLength={10000}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Share your thoughts, feedback, or follow-up questions…"
                className="w-full rounded-xl border border-hive-border bg-hive-elevated p-3.5 text-sm text-hive-ink placeholder:text-hive-muted transition focus:border-hive-honey focus:outline-none"
              />
              <MarkdownHint />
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
          ) : (
            <p className="rounded-xl border border-hive-border bg-hive-recessed/50 px-4 py-3 text-xs text-hive-muted">
              Comments are closed on removed or deleted posts.
            </p>
          )
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hive-border bg-hive-recessed/50 px-4 py-3.5">
            <div>
              <p className="text-sm font-bold text-hive-ink">Sign in to join the conversation</p>
              <p className="text-xs text-hive-muted">
                Comment, reply in nested threads, and vote on answers.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-full border border-hive-border bg-hive-surface px-4 py-1.5 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
              >
                Sign In
              </Link>
              <Link
                to="/signup"
                className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                Join Hive
              </Link>
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between border-t border-hive-border pt-4">
          <span className="text-xs font-bold text-hive-ink">{activeCommentCount} Comments</span>
          <label className="flex items-center gap-1.5 text-xs text-hive-muted">
            Sort by:
            <select
              value={commentSort}
              onChange={(e) => setCommentSort(e.target.value)}
              className="rounded-lg border border-hive-border bg-hive-elevated px-2 py-1 text-xs font-bold text-hive-honey focus:outline-none"
            >
              <option value="top">Top</option>
              <option value="new">New</option>
            </select>
          </label>
        </div>

        <div className="mt-2">
          {commentsError ? (
            <div className="py-6 text-center">
              <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                {commentsError.message || 'Could not load comments.'}
              </p>
              <button
                type="button"
                onClick={() => loadComments()}
                className="mt-3 rounded-full border border-hive-border px-4 py-1.5 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
              >
                Retry
              </button>
            </div>
          ) : commentTree.length === 0 ? (
            <p className="py-8 text-center text-sm text-hive-muted">
              No comments yet — be the first to start the buzz.
            </p>
          ) : (
            commentTree.map((comment) => (
              <CommentNode
                key={comment._id}
                comment={comment}
                activeUser={activeUser}
                isAuthenticated={isAuthenticated}
                isModerator={isModerator}
                isActivePost={isActivePost}
                onReply={handleAddComment}
                onEdit={handleCommentEdit}
                onVote={handleCommentVote}
                onDelete={handleCommentDelete}
                onModRemoveRequest={(target) => setModRemoveCommentTarget(target)}
                onReplyError={(msg) => pushToast(msg, 'danger')}
              />
            ))
          )}
        </div>
      </section>

      {editPostOpen && (
        <EditPostModal
          post={post}
          onClose={() => setEditPostOpen(false)}
          onSaved={(updated) => setPost((prev) => ({ ...prev, ...updated }))}
        />
      )}

      {modRemovePostOpen && (
        <ModRemoveModal
          targetType="post"
          previewText={post.title}
          onConfirm={(reason) => moderatorRemovePost(post._id, reason)}
          onClose={() => setModRemovePostOpen(false)}
        />
      )}

      {modRemoveCommentTarget && (
        <ModRemoveModal
          targetType="comment"
          previewText={modRemoveCommentTarget.content}
          onConfirm={(reason) => handleModRemoveComment(modRemoveCommentTarget._id, reason)}
          onClose={() => setModRemoveCommentTarget(null)}
        />
      )}
    </main>
  );
}
