import { useEffect, useState } from 'react';

const OPTION_CLASS =
  'rounded-full bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]';

export default function PastedPhotoDialog({ photos }) {
  const { avatar, banner, incomingFile, clearIncoming } = photos;
  const [preview, setPreview] = useState('');

  useEffect(() => {
    if (!incomingFile) return undefined;
    const url = URL.createObjectURL(incomingFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [incomingFile]);

  useEffect(() => {
    if (!incomingFile) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') clearIncoming();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [incomingFile, clearIncoming]);

  if (!incomingFile) return null;

  function applyTo(photo) {
    clearIncoming();
    photo.pick(incomingFile);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pasted-photo-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) clearIncoming();
      }}
    >
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hivePop">
        <h2 id="pasted-photo-title" className="text-base font-extrabold text-hive-ink">
          Use this photo as
        </h2>
        {preview && (
          <img
            src={preview}
            alt="Selected"
            className="max-h-52 w-full rounded-xl border border-hive-border object-contain"
          />
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            autoFocus
            disabled={avatar.busy}
            onClick={() => applyTo(avatar)}
            className={OPTION_CLASS}
          >
            Profile photo
          </button>
          <button
            type="button"
            disabled={banner.busy}
            onClick={() => applyTo(banner)}
            className={OPTION_CLASS}
          >
            Background
          </button>
          <button
            type="button"
            onClick={clearIncoming}
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
