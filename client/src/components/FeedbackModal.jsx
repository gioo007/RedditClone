import { useEffect, useState } from 'react';
import api from '../api/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { CloseIcon, FeedbackIcon } from './Icons.jsx';

const CATEGORIES = [
  {
    id: 'bug',
    label: 'Bug Report',
    placeholder: 'What happened, what did you expect, and how can we reproduce it?',
  },
  {
    id: 'feature',
    label: 'Feature Request',
    placeholder: 'Describe the feature and how it would improve HivePost…',
  },
  {
    id: 'other',
    label: 'Other',
    placeholder: 'Share your thoughts, questions, or general feedback…',
  },
];

const MAX_SUBJECT = 140;
const MAX_MESSAGE = 2000;

export default function FeedbackModal({ onClose }) {
  const { isAuthenticated, user } = useAuth();
  const { pushToast } = useHive();

  const [category, setCategory] = useState('bug');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const pageUrl = typeof window !== 'undefined' ? window.location.href : '';
  const pagePath = typeof window !== 'undefined' ? window.location.pathname : '';
  const activeCategory = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];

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
    if (submitting) return;

    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();
    const trimmedEmail = contactEmail.trim();

    if (trimmedSubject.length < 3) {
      setError('Enter a subject of at least 3 characters.');
      return;
    }
    if (trimmedMessage.length < 10) {
      setError('Enter a description of at least 10 characters.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address or leave it blank.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await api.feedback.submit({
        category,
        subject: trimmedSubject,
        message: trimmedMessage,
        pageUrl: pageUrl.slice(0, 500),
        ...(trimmedEmail ? { contactEmail: trimmedEmail } : {}),
      });
      pushToast('Thanks! Your feedback was submitted.');
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not send feedback right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hivePop sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-hive-border pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hive-nectar text-hive-honey">
              <FeedbackIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 id="feedback-modal-title" className="text-base font-extrabold text-hive-ink">
                Send Feedback
              </h2>
              <p className="text-xs text-hive-muted">
                Report a bug, suggest a feature, or share a note with the team.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close feedback modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <span className="block text-xs font-bold text-hive-ink">Category</span>
            <div
              className="mt-1.5 flex flex-wrap gap-2"
              role="group"
              aria-label="Feedback category"
            >
              {CATEGORIES.map((item) => {
                const selected = item.id === category;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setCategory(item.id);
                      setError('');
                    }}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition active:scale-95 ${
                      selected
                        ? 'border-hive-honey bg-hive-nectar text-hive-honey'
                        : 'border-hive-border bg-hive-elevated text-hive-secondary hover:border-hive-borderStrong hover:text-hive-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="feedback-subject" className="text-xs font-bold text-hive-ink">
                Subject
              </label>
              <span className="tabular-nums text-[11px] text-hive-muted">
                {subject.length}/{MAX_SUBJECT}
              </span>
            </div>
            <input
              id="feedback-subject"
              type="text"
              autoFocus
              required
              maxLength={MAX_SUBJECT}
              value={subject}
              disabled={submitting}
              onChange={(e) => {
                setSubject(e.target.value);
                setError('');
              }}
              placeholder={
                category === 'bug'
                  ? 'e.g., Upvote button flickers on refresh'
                  : category === 'feature'
                    ? 'e.g., Add pinned posts in communities'
                    : 'Short summary'
              }
              className="mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 py-2.5 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="feedback-message" className="text-xs font-bold text-hive-ink">
                Description
              </label>
              <span className="tabular-nums text-[11px] text-hive-muted">
                {message.length}/{MAX_MESSAGE}
              </span>
            </div>
            <textarea
              id="feedback-message"
              rows={4}
              required
              maxLength={MAX_MESSAGE}
              value={message}
              disabled={submitting}
              onChange={(e) => {
                setMessage(e.target.value);
                setError('');
              }}
              placeholder={activeCategory.placeholder}
              className="mt-1 w-full resize-y rounded-xl border border-hive-border bg-hive-elevated p-3 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none disabled:opacity-60"
            />
          </div>

          {!isAuthenticated && (
            <div>
              <label htmlFor="feedback-email" className="text-xs font-bold text-hive-ink">
                Contact Email <span className="font-normal text-hive-muted">(optional)</span>
              </label>
              <input
                id="feedback-email"
                type="email"
                autoComplete="email"
                maxLength={254}
                value={contactEmail}
                disabled={submitting}
                onChange={(e) => {
                  setContactEmail(e.target.value);
                  setError('');
                }}
                placeholder="you@example.com — in case we need follow-up"
                className="mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 py-2.5 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none disabled:opacity-60"
              />
            </div>
          )}

          <p className="truncate text-[11px] text-hive-muted">
            {isAuthenticated && user?.username
              ? `Submitting as u/${user.username}`
              : 'Submitting as guest'}
            {pagePath ? ` · Current page: ${pagePath}` : ''}
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-hive-border pt-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink active:scale-95 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] shadow-sm transition hover:bg-hive-honeyHover active:scale-95 disabled:opacity-50 dark:text-[#1F170E]"
          >
            {submitting ? 'Sending…' : 'Submit Feedback'}
          </button>
        </div>
      </form>
    </div>
  );
}
