import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { extractDomain, formatCompact, formatTimeAgo } from '../utils/formatters.js';
import { isUserCommunityModerator } from '../utils/hiveHelpers.js';
import { resolveImageUrl } from '../utils/imageUpload.js';
import EditPostModal from './EditPostModal.jsx';
import HexAvatar from './HexAvatar.jsx';
import {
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
} from './Icons.jsx';
import { MarkdownPreview } from './Markdown.jsx';
import ModRemoveModal from './ModRemoveModal.jsx';

export default function PostCard({ post, hideCommunity = false, isModerator }) {
  const {
    communities,
    votePost,
    savedPostIds,
    toggleSavePost,
    summarizePost,
    deletePost,
    moderatorRemovePost,
    activeUser,
    pushToast,
  } = useHive();
  const { prefs } = usePreferences();

  const [summarizing, setSummarizing] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [modRemoveOpen, setModRemoveOpen] = useState(false);

  const isSaved = savedPostIds.includes(post._id);
  const isCompact = prefs.density === 'compact';
  const isOwner = Boolean(
    activeUser?.username &&
    post.author?.username &&
    activeUser.username.toLowerCase() === post.author.username.toLowerCase()
  );

  const matchedCommunity = communities.find(
    (c) => c.name.toLowerCase() === (post.community?.name || '').toLowerCase()
  );
  const canModerate =
    typeof isModerator === 'boolean'
      ? isModerator
      : isUserCommunityModerator(matchedCommunity, activeUser);
  const isActivePost = !post.isDeleted && !post.isRemoved;
  const isSummaryVisible = summaryOpen && Boolean(post.aiSummary?.text);

  async function handleSummarize() {
    if (post.aiSummary?.text) {
      setSummaryOpen((open) => !open);
      return;
    }
    setSummarizing(true);
    try {
      await summarizePost(post._id);
      setSummaryOpen(true);
    } catch (err) {
      pushToast(err.message || 'Could not summarize post', 'danger');
    } finally {
      setSummarizing(false);
    }
  }

  function handleShare() {
    const shareUrl = `${window.location.origin}/post/${post._id}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    pushToast('Post link copied to clipboard');
  }

  return (
    <>
      <article
        className={`group flex rounded-2xl border border-hive-border bg-hive-surface shadow-hive transition duration-150 hover:border-hive-borderStrong hover:shadow-hiveHover ${
          isCompact ? 'p-2.5' : 'p-0'
        }`}
      >
        {/* Vote rail (tablet / desktop) */}
        <div
          className={`hidden shrink-0 flex-col items-center justify-start gap-1 sm:flex ${
            isCompact
              ? 'mr-2.5 w-9 pt-0.5'
              : 'w-12 rounded-l-2xl border-r border-hive-border/70 bg-hive-recessed/55 py-3.5'
          }`}
        >
          <button
            type="button"
            disabled={!isActivePost}
            onClick={() => {
              if (!isActivePost) return;
              votePost(post._id, 1, post.userVote || 0, post.score ?? 0, post.author?._id);
            }}
            aria-label="Upvote post"
            aria-pressed={post.userVote === 1}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 ${
              post.userVote === 1
                ? 'bg-hive-nectar text-hive-honey'
                : 'text-hive-muted hover:bg-hive-nectar/70 hover:text-hive-honey'
            }`}
          >
            <UpvoteIcon className="h-4 w-4" filled={post.userVote === 1} />
          </button>

          <span
            className={`tabular-nums text-xs font-extrabold ${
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
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 ${
              post.userVote === -1
                ? 'bg-hive-downvoteSoft text-hive-downvote'
                : 'text-hive-muted hover:bg-hive-downvoteSoft/70 hover:text-hive-downvote'
            }`}
          >
            <DownvoteIcon className="h-4 w-4" filled={post.userVote === -1} />
          </button>
        </div>

        {/* Content body */}
        <div className={`min-w-0 flex-1 ${isCompact ? 'py-0.5' : 'p-3.5 sm:p-4'}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-hive-muted">
            {!hideCommunity && post.community?.name && (
              <>
                <Link
                  to={`/h/${post.community.name}`}
                  className="inline-flex items-center gap-1.5 font-bold text-hive-ink transition hover:text-hive-honey"
                >
                  <HexAvatar name={post.community.name} src={post.community.iconUrl} size="xs" />
                  <span>h/{post.community.name}</span>
                </Link>
                <span aria-hidden="true">·</span>
              </>
            )}
            <Link
              to={`/u/${post.author?.username || ''}`}
              className="font-medium text-hive-secondary transition hover:text-hive-honey"
            >
              u/{post.author?.username || 'unknown'}
            </Link>
            <span aria-hidden="true">·</span>
            <time dateTime={post.createdAt}>{formatTimeAgo(post.createdAt)}</time>
            {post.editedAt && (
              <span
                className="text-[11px] italic text-hive-muted"
                title={`Edited ${new Date(post.editedAt).toLocaleString()}`}
              >
                (edited)
              </span>
            )}
            {post.isRecommended && (
              <span className="rounded-md bg-hive-nectar px-1.5 py-0.5 text-[11px] font-semibold text-hive-honey">
                Recommended
              </span>
            )}
            {post.type === 'link' && (
              <span className="rounded-md bg-hive-nectar px-1.5 py-0.5 text-[11px] font-semibold text-hive-honey">
                Link
              </span>
            )}
            {post.type === 'image' && (
              <span className="rounded-md bg-hive-nectar px-1.5 py-0.5 text-[11px] font-semibold text-hive-honey">
                Image
              </span>
            )}
          </div>

          <h2
            className={`mt-1.5 font-bold leading-snug tracking-tight text-hive-ink ${
              isCompact ? 'text-[15px]' : 'text-[17px]'
            }`}
          >
            <Link to={`/post/${post._id}`} className="transition hover:text-hive-honey">
              {post.title}
            </Link>
          </h2>

          {!isCompact && post.type === 'link' && post.linkUrl && (
            <a
              href={post.linkUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2.5 inline-flex max-w-full items-center gap-2 rounded-xl border border-hive-border bg-hive-nectarSoft px-3 py-2 text-xs font-semibold text-hive-honey transition hover:border-hive-honey"
            >
              <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{extractDomain(post.linkUrl)}</span>
            </a>
          )}

          {!isCompact && post.type === 'image' && post.imageUrl && (
            <Link
              to={`/post/${post._id}`}
              className="mt-2.5 block overflow-hidden rounded-xl border border-hive-border"
            >
              <img
                src={resolveImageUrl(post.imageUrl)}
                alt={post.title}
                className="max-h-96 w-full object-cover transition duration-200 group-hover:scale-[1.01]"
              />
            </Link>
          )}

          {!isCompact && post.content && (
            <p className="mt-2 line-clamp-3 max-w-[68ch] text-sm leading-relaxed text-hive-secondary">
              <MarkdownPreview text={post.content} />
            </p>
          )}

          {isSummaryVisible && (
            <div className="mt-3 rounded-xl border border-hive-amber/35 bg-hive-nectarSoft p-3 text-xs leading-relaxed text-hive-ink">
              <div className="mb-1 flex items-center gap-1.5 font-bold text-hive-honey">
                <SparkleIcon className="h-3.5 w-3.5" />
                <span>Nectar AI Summary</span>
              </div>
              <p className="text-hive-secondary">{post.aiSummary.text}</p>
            </div>
          )}

          {/* Action bar */}
          <div className="mt-3 flex flex-wrap items-center gap-1 text-xs font-semibold text-hive-muted">
            {/* Horizontal mobile vote pill (< sm) */}
            <div className="mr-1 inline-flex items-center rounded-full border border-hive-border bg-hive-recessed/70 p-0.5 sm:hidden">
              <button
                type="button"
                disabled={!isActivePost}
                onClick={() => {
                  if (!isActivePost) return;
                  votePost(post._id, 1, post.userVote || 0, post.score ?? 0, post.author?._id);
                }}
                aria-label="Upvote post"
                aria-pressed={post.userVote === 1}
                className={`flex h-7 w-7 items-center justify-center rounded-full transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 ${
                  post.userVote === 1
                    ? 'bg-hive-nectar text-hive-honey'
                    : 'text-hive-muted hover:text-hive-honey'
                }`}
              >
                <UpvoteIcon className="h-3.5 w-3.5" filled={post.userVote === 1} />
              </button>
              <span
                className={`min-w-[1.5rem] px-1 text-center tabular-nums text-xs font-extrabold ${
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
                className={`flex h-7 w-7 items-center justify-center rounded-full transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 ${
                  post.userVote === -1
                    ? 'bg-hive-downvoteSoft text-hive-downvote'
                    : 'text-hive-muted hover:text-hive-downvote'
                }`}
              >
                <DownvoteIcon className="h-3.5 w-3.5" filled={post.userVote === -1} />
              </button>
            </div>

            <Link
              to={`/post/${post._id}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition active:scale-95 hover:bg-hive-recessed hover:text-hive-ink sm:px-2.5"
            >
              <CommentIcon className="h-4 w-4" />
              <span className="tabular-nums">{post.commentCount}</span>
              <span className="hidden sm:inline">
                {post.commentCount === 1 ? 'Comment' : 'Comments'}
              </span>
            </Link>

            {prefs.showAiSummaries && isActivePost && (
              <button
                type="button"
                onClick={handleSummarize}
                disabled={summarizing}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
                  isSummaryVisible
                    ? 'bg-hive-nectar text-hive-honey'
                    : 'hover:bg-hive-nectar/70 hover:text-hive-honey'
                }`}
              >
                <SparkleIcon className="h-4 w-4" />
                <span>
                  {summarizing ? 'Summarizing…' : isSummaryVisible ? 'Hide summary' : 'AI Summary'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={!isActivePost}
              onClick={() => {
                if (!isActivePost) return;
                toggleSavePost(post._id);
              }}
              aria-pressed={isSaved}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isSaved
                  ? 'bg-hive-nectar text-hive-honey'
                  : 'hover:bg-hive-recessed hover:text-hive-ink'
              }`}
            >
              <BookmarkIcon className="h-4 w-4" filled={isSaved} />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition hover:bg-hive-recessed hover:text-hive-ink"
            >
              <ShareIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Share</span>
            </button>

            {(isOwner || canModerate) && isActivePost && (
              <div className="ml-auto flex items-center gap-1">
                {isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink"
                      aria-label="Edit post"
                    >
                      <EditIcon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePost(post._id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-hive-muted transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      aria-label="Delete post"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                  </>
                )}

                {canModerate && (
                  <button
                    type="button"
                    onClick={() => setModRemoveOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-amber-700 transition hover:bg-red-50 hover:text-red-600 dark:text-amber-400 dark:hover:bg-red-950/40"
                    aria-label="Remove post as moderator"
                  >
                    <ShieldIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Remove</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </article>

      {editOpen && <EditPostModal post={post} onClose={() => setEditOpen(false)} />}

      {modRemoveOpen && (
        <ModRemoveModal
          targetType="post"
          previewText={post.title}
          onConfirm={(reason) => moderatorRemovePost(post._id, reason)}
          onClose={() => setModRemoveOpen(false)}
        />
      )}
    </>
  );
}
