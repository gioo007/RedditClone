import { useState } from 'react';

export default function CommentForm({
  initialValue = '',
  placeholder = 'What are your thoughts?',
  submitLabel = 'Comment',
  autoFocus = false,
  onSubmit,
  onCancel,
}) {
  const [content, setContent] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const trimmed = content.trim();

  async function handleSubmit(e) {
    e.preventDefault();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError('');
    try {
      await onSubmit(trimmed);
      setContent('');
    } catch (err) {
      setError(err?.message || 'Failed to submit comment');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        rows={3}
        maxLength={10000}
        className="w-full resize-y rounded border border-reddit-border bg-white p-2.5 text-sm text-reddit-ink placeholder:text-reddit-muted focus:border-reddit-blue focus:outline-none"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-full px-3 py-1 text-xs font-semibold text-reddit-muted hover:bg-zinc-100"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={!trimmed || submitting}
          className="rounded-full bg-reddit-blue px-4 py-1 text-xs font-bold text-white transition hover:bg-reddit-blueHover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
