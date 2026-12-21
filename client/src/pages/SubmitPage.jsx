import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import HexAvatar from '../components/HexAvatar.jsx';
import { FileTextIcon, ImageIcon, LinkIcon } from '../components/Icons.jsx';
import { MarkdownHint } from '../components/Markdown.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';

export default function SubmitPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isLoading: authLoading } = useAuth();
  const { communities, createPost, isAuthenticated } = useHive();

  const paramHive = searchParams.get('hive') || '';
  const initialType = ['text', 'link', 'image'].includes(searchParams.get('type'))
    ? searchParams.get('type')
    : 'text';

  const [hiveName, setHiveName] = useState(paramHive || communities[0]?.name || '');
  const [type, setType] = useState(initialType);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!hiveName && communities.length > 0) {
      setHiveName(paramHive || communities[0].name);
    }
  }, [hiveName, communities, paramHive]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-6 w-48 rounded bg-hive-recessed" />
          <div className="mt-4 h-10 w-full rounded bg-hive-recessed" />
          <div className="mt-4 h-36 w-full rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <main className="mx-auto max-w-2xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">Sign in to create a post</h1>
          <p className="mt-1 text-sm text-hive-muted">
            You need a HivePost account to publish discussions, links, or images.
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Link
              to="/login"
              className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
            >
              Sign In
            </Link>
            <Link
              to="/signup"
              className="rounded-full border border-hive-border px-5 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
            >
              Create Account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!hiveName) {
      setError('Choose a hive before publishing.');
      return;
    }
    if (!title.trim()) {
      setError('Give your post a clear title.');
      return;
    }
    if (type === 'link' && !linkUrl.trim()) {
      setError('Enter a valid URL for a link post.');
      return;
    }
    if (type === 'image' && !imageUrl.trim()) {
      setError('Enter an image URL for an image post.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createPost(hiveName, {
        title: title.trim(),
        type,
        content: content.trim(),
        linkUrl: type === 'link' ? linkUrl.trim() : '',
        imageUrl: type === 'image' ? imageUrl.trim() : '',
      });
      navigate(`/post/${created._id}`);
    } catch (err) {
      setError(
        err?.details?.[0]?.message || err?.message || 'Could not publish your post right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-hive-ink">Create a Post</h1>
        <p className="mt-0.5 text-sm text-hive-muted">
          Pick a hive and share a discussion, resource link, or image with the community.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6"
      >
        {/* Choose Hive */}
        <div>
          <label
            htmlFor="post-hive"
            className="block text-xs font-bold uppercase tracking-wider text-hive-muted"
          >
            Choose a Hive
          </label>
          <div className="mt-2 flex items-center gap-3">
            <HexAvatar name={hiveName || 'H'} size="sm" />
            <select
              id="post-hive"
              value={hiveName}
              onChange={(e) => setHiveName(e.target.value)}
              className="h-10 flex-1 rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm font-semibold text-hive-ink focus:border-hive-honey focus:outline-none sm:max-w-xs"
            >
              {hiveName &&
                !communities.some((c) => c.name.toLowerCase() === hiveName.toLowerCase()) && (
                  <option value={hiveName}>h/{hiveName}</option>
                )}
              {communities.length === 0
                ? !hiveName && <option value="">No communities available</option>
                : communities.map((c) => (
                    <option key={c._id} value={c.name}>
                      h/{c.name} — {c.title}
                    </option>
                  ))}
            </select>
          </div>
        </div>

        {/* Post Type Selector */}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-hive-recessed/70 p-1">
          {[
            { id: 'text', label: 'Discussion', icon: FileTextIcon },
            { id: 'link', label: 'Link', icon: LinkIcon },
            { id: 'image', label: 'Image', icon: ImageIcon },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setType(id)}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition ${
                type === id
                  ? 'bg-hive-surface text-hive-honey shadow-sm'
                  : 'text-hive-secondary hover:text-hive-ink'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Title */}
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="post-title" className="text-sm font-bold text-hive-ink">
              Title
            </label>
            <span className="tabular-nums text-xs text-hive-muted">{title.length}/300</span>
          </div>
          <input
            id="post-title"
            type="text"
            maxLength={300}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="An interesting, clear title…"
            className="mt-1.5 h-11 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
          />
        </div>

        {/* Conditional Link / Image URL */}
        {type === 'link' && (
          <div>
            <label htmlFor="post-link" className="text-sm font-bold text-hive-ink">
              Link URL
            </label>
            <input
              id="post-link"
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com/article"
              className="mt-1.5 h-11 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
            />
          </div>
        )}

        {type === 'image' && (
          <div>
            <label htmlFor="post-image" className="text-sm font-bold text-hive-ink">
              Image URL
            </label>
            <input
              id="post-image"
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://images.unsplash.com/..."
              className="mt-1.5 h-11 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
            />
            {/^https?:\/\//i.test(imageUrl.trim()) && (
              <div className="mt-3 overflow-hidden rounded-xl border border-hive-border bg-hive-recessed/50">
                <img
                  src={imageUrl.trim()}
                  alt="Post preview"
                  className="max-h-64 w-full object-contain"
                />
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div>
          <label htmlFor="post-content" className="text-sm font-bold text-hive-ink">
            Body <span className="font-normal text-hive-muted">(optional)</span>
          </label>
          <textarea
            id="post-content"
            rows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Add context, takeaways, or a question to kick off the conversation…"
            className="mt-1.5 w-full rounded-xl border border-hive-border bg-hive-elevated p-3.5 text-sm leading-relaxed text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
          />
          <MarkdownHint />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-hive-border pt-4">
          <Link
            to="/"
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-full bg-hive-honey px-6 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
          >
            {submitting ? 'Publishing…' : 'Publish to Hive'}
          </button>
        </div>
      </form>
    </main>
  );
}
