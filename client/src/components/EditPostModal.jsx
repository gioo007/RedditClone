import { useEffect, useState } from 'react';
import { useHive } from '../context/HiveContext.jsx';
import { CloseIcon, EditIcon } from './Icons.jsx';
import { MarkdownHint } from './Markdown.jsx';

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function EditPostModal({ post, onClose, onSaved }) {
  const { updatePost } = useHive();
  const [content, setContent] = useState(post.content || '');
  const [linkUrl, setLinkUrl] = useState(post.linkUrl || '');
  const [imageUrl, setImageUrl] = useState(post.imageUrl || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const payload = { content: content.trim() };

    if (post.type === 'link') {
      const trimmedLink = linkUrl.trim();
      if (!trimmedLink || !isValidHttpUrl(trimmedLink)) {
        setError('Enter a valid http:// or https:// link URL.');
        return;
      }
      payload.linkUrl = trimmedLink;
    }

    if (post.type === 'image') {
      const trimmedImage = imageUrl.trim();
      if (!trimmedImage || !isValidHttpUrl(trimmedImage)) {
        setError('Enter a valid http:// or https:// image URL.');
        return;
      }
      payload.imageUrl = trimmedImage;
    }

    setSaving(true);
    try {
      const updated = await updatePost(post._id, payload);
      onSaved?.(updated);
      onClose();
    } catch (err) {
      const firstDetail = err?.details?.[0];
      setError(
        firstDetail
          ? `${firstDetail.field ? `${firstDetail.field}: ` : ''}${firstDetail.message}`
          : err?.message || 'Could not update post.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-post-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[90dvh] w-full max-w-xl space-y-4 overflow-y-auto overscroll-contain rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hivePop sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-hive-border pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-hive-nectar text-hive-honey">
              <EditIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 id="edit-post-title" className="text-base font-extrabold text-hive-ink">
                Edit Post
              </h2>
              <p className="text-xs text-hive-muted">
                h/{post.community?.name} · Post titles cannot be changed after publishing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close edit modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl border border-hive-border/80 bg-hive-recessed/50 px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-hive-muted">Title</p>
          <p className="mt-0.5 text-sm font-bold text-hive-ink">{post.title}</p>
        </div>

        {post.type === 'link' && (
          <div>
            <label htmlFor="edit-post-link" className="text-xs font-bold text-hive-ink">
              Link URL
            </label>
            <input
              id="edit-post-link"
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com/article"
              className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
            />
          </div>
        )}

        {post.type === 'image' && (
          <div>
            <label htmlFor="edit-post-image" className="text-xs font-bold text-hive-ink">
              Image URL
            </label>
            <input
              id="edit-post-image"
              type="url"
              required
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://images.unsplash.com/..."
              className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
            />
            {imageUrl.trim() && isValidHttpUrl(imageUrl.trim()) && (
              <div className="mt-2.5 overflow-hidden rounded-xl border border-hive-border bg-hive-recessed/40">
                <img
                  src={imageUrl.trim()}
                  alt="Updated preview"
                  className="max-h-48 w-full object-contain"
                />
              </div>
            )}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="edit-post-content" className="text-xs font-bold text-hive-ink">
              Body
            </label>
            <span className="tabular-nums text-[11px] text-hive-muted">
              {content.length.toLocaleString()}/40,000
            </span>
          </div>
          <textarea
            id="edit-post-content"
            rows={6}
            maxLength={40000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Update your post details…"
            className="mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated p-3.5 text-sm leading-relaxed text-hive-ink focus:border-hive-honey focus:outline-none"
          />
          <MarkdownHint />
        </div>

        {post.aiSummary?.text && (
          <p className="rounded-xl border border-hive-amber/35 bg-hive-nectarSoft px-3 py-2 text-xs text-hive-secondary">
            Updating the post body will clear its cached AI summary.
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-hive-border pt-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
