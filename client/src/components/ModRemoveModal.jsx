import { useEffect, useState } from 'react';
import { CloseIcon, ShieldIcon } from './Icons.jsx';

export default function ModRemoveModal({
  targetType = 'post',
  previewText = '',
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onConfirm(reason.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err?.message || `Could not remove ${targetType}.`);
    } finally {
      setSubmitting(false);
    }
  }

  const label = targetType === 'comment' ? 'Comment' : 'Post';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mod-remove-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hivePop sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-hive-border pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-300">
              <ShieldIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 id="mod-remove-title" className="text-base font-extrabold text-hive-ink">
                Remove {label} as Moderator
              </h2>
              <p className="text-xs text-hive-muted">
                This hides the {targetType}&apos;s content across the community.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close moderation modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {previewText && (
          <div className="rounded-xl border border-hive-border/80 bg-hive-recessed/50 px-3.5 py-2.5">
            <p className="line-clamp-3 text-xs leading-relaxed text-hive-secondary">
              &ldquo;{previewText}&rdquo;
            </p>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="mod-remove-reason" className="text-xs font-bold text-hive-ink">
              Removal Reason <span className="font-normal text-hive-muted">(optional)</span>
            </label>
            <span className="tabular-nums text-[11px] text-hive-muted">{reason.length}/300</span>
          </div>
          <textarea
            id="mod-remove-reason"
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Violates community rule 1"
            className="mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated p-3 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-hive-border pt-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-full bg-red-600 px-5 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            {submitting ? 'Removing…' : `Remove ${label}`}
          </button>
        </div>
      </form>
    </div>
  );
}
