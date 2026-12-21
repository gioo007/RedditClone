import { useEffect } from 'react';

export default function ChatDialog({ title, titleId, onClose, children }) {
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
        aria-labelledby={titleId}
        className="max-h-full w-full max-w-sm overflow-y-auto rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-bold text-hive-ink">
            {title}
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
        {children}
      </div>
    </div>
  );
}
