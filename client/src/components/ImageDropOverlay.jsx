import { createPortal } from 'react-dom';
import { ImageIcon } from './Icons.jsx';

export default function ImageDropOverlay({ show }) {
  if (!show) return null;
  return createPortal(
    <div
      data-testid="drop-overlay"
      className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-6"
    >
      <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-hive-honey bg-hive-surface px-10 py-8 text-hive-ink shadow-hivePop">
        <ImageIcon className="h-8 w-8 text-hive-honey" />
        <p className="text-sm font-extrabold">Drop your photo here</p>
      </div>
    </div>,
    document.body
  );
}
