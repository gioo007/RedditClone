import { useHive } from '../context/HiveContext.jsx';
import { CloseIcon, HexagonIcon } from './Icons.jsx';

export default function ToastContainer() {
  const { toasts, dismissToast } = useHive();

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-50 flex flex-col items-stretch gap-2 sm:bottom-5 sm:left-auto sm:right-5 sm:items-end"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold shadow-hivePop transition ${
            toast.tone === 'danger'
              ? 'border-red-300 bg-red-600 text-white'
              : 'border-hive-borderStrong bg-hive-ink text-hive-surface dark:bg-hive-gold dark:text-[#1F170E]'
          }`}
        >
          <HexagonIcon className="h-4 w-4 shrink-0 text-hive-gold dark:text-[#1F170E]" />
          <span className="min-w-0 flex-1 break-words">{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="ml-auto shrink-0 rounded p-0.5 opacity-75 transition hover:opacity-100"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
