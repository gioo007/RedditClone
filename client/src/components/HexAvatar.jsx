import { getHexPalette } from '../utils/formatters.js';
import { resolveImageUrl } from '../utils/imageUpload.js';

const SIZES = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-20 w-20 text-2xl',
};

export default function HexAvatar({
  name = 'H',
  src = '',
  size = 'sm',
  accent = '',
  className = '',
}) {
  const palette = accent ? { bg: accent, fg: '#FFFDF8' } : getHexPalette(name);
  const initials = (name || 'H')
    .replace(/^h\//i, '')
    .replace(/^u\//i, '')
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className={`hex-clip inline-flex shrink-0 items-center justify-center overflow-hidden font-extrabold tracking-tight select-none ${
        SIZES[size] || SIZES.sm
      } ${className}`}
      style={{ backgroundColor: palette.bg, color: palette.fg }}
      aria-hidden="true"
    >
      {src ? (
        <img src={resolveImageUrl(src)} alt="" className="h-full w-full object-cover" />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
