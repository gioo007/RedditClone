import { imageSrc } from '../utils/chatImage.js';
import { resolveImageUrl } from '../utils/imageUpload.js';
import { ImageIcon } from './Icons.jsx';
import ImageFileButton from './ImageFileButton.jsx';

const ACTION_CLASS =
  'rounded-full border border-hive-border px-3.5 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed disabled:opacity-50';

export default function ImageField({
  picture,
  currentUrl = '',
  preparing,
  error,
  disabled = false,
  onFile,
  onClear,
}) {
  const preview = picture ? imageSrc(picture) : resolveImageUrl(currentUrl);
  const locked = disabled || preparing;

  return (
    <div>
      <p className="text-sm font-bold text-hive-ink">Photo</p>
      {preview ? (
        <div className="mt-1.5 space-y-2.5">
          <div className="overflow-hidden rounded-xl border border-hive-border bg-hive-recessed/50">
            <img src={preview} alt="Post preview" className="max-h-64 w-full object-contain" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ImageFileButton onFile={onFile} disabled={locked} className={ACTION_CLASS}>
              Change photo
            </ImageFileButton>
            {picture && (
              <button type="button" onClick={onClear} disabled={locked} className={ACTION_CLASS}>
                {currentUrl ? 'Keep original' : 'Remove'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <ImageFileButton
          onFile={onFile}
          disabled={locked}
          className="mt-1.5 flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-hive-borderStrong bg-hive-elevated px-4 py-8 text-sm font-bold text-hive-ink transition hover:border-hive-honey disabled:opacity-50"
        >
          <ImageIcon className="h-6 w-6 text-hive-honey" />
          <span>Choose a photo</span>
          <span className="text-xs font-normal text-hive-muted">
            or drag one here, or paste with Ctrl+V · JPG, PNG or WebP
          </span>
        </ImageFileButton>
      )}
      {preparing && (
        <p role="status" className="mt-2 text-xs text-hive-muted">
          Preparing image…
        </p>
      )}
      {picture && !preparing && !error && (
        <p role="status" className="mt-2 text-xs font-bold text-green-700 dark:text-green-400">
          ✓ Photo added. It uploads when you save the post.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
