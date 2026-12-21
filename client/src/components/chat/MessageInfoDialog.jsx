import { useEffect, useState } from 'react';
import api from '../../api/index.js';
import { messageInfoRows } from '../../utils/messageInfo.js';

/**
 * "Message info" window for one of your own messages: when it was sent, delivered and
 * seen. Loads fresh times from the server each time it opens.
 */
export default function MessageInfoDialog({ conversationId, message, onClose }) {
  const [state, setState] = useState({ status: 'loading', info: null });

  useEffect(() => {
    let active = true;
    api.chat
      .messageInfo(conversationId, message._id)
      .then((res) => {
        if (active) setState({ status: 'ready', info: res.data.info });
      })
      .catch(() => {
        if (active) setState({ status: 'error', info: null });
      });
    return () => {
      active = false;
    };
  }, [conversationId, message._id]);

  useEffect(() => {
    function handleKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="message-info-title"
        className="w-full max-w-sm rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive"
      >
        <div className="flex items-center justify-between">
          <h2 id="message-info-title" className="text-sm font-bold text-hive-ink">
            Message info
          </h2>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close"
            className="rounded-full px-2 py-0.5 text-sm font-bold text-hive-secondary hover:bg-hive-recessed"
          >
            ✕
          </button>
        </div>

        <p className="mt-3 line-clamp-3 whitespace-pre-wrap break-words rounded-xl bg-hive-recessed px-3 py-2 text-sm text-hive-ink [overflow-wrap:anywhere]">
          {message.body}
        </p>

        {state.status === 'loading' && <p className="mt-4 text-xs text-hive-muted">Loading…</p>}
        {state.status === 'error' && (
          <p className="mt-4 text-xs font-semibold text-red-600">
            Couldn’t load message info. Please try again.
          </p>
        )}
        {state.status === 'ready' && (
          <dl className="mt-4 space-y-2.5">
            {messageInfoRows(state.info).map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-4">
                <dt className="text-xs font-bold text-hive-secondary">
                  <span
                    aria-hidden="true"
                    className={row.done ? 'text-hive-honey' : 'text-hive-muted'}
                  >
                    {row.done ? '✓' : '○'}
                  </span>{' '}
                  {row.label}
                </dt>
                <dd
                  className={`text-right text-xs ${row.done ? 'text-hive-ink' : 'italic text-hive-muted'}`}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
