export function formatTimeAgo(isoString) {
  if (!isoString) return 'just now';
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));

  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMon = Math.floor(diffDay / 30);
  if (diffMon < 12) return `${diffMon}mo ago`;
  return `${Math.floor(diffMon / 12)}y ago`;
}

export function formatCompact(value) {
  const num = Number(value) || 0;
  if (Math.abs(num) >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (Math.abs(num) >= 1_000) {
    return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(num);
}

export function formatJoinDate(isoString) {
  if (!isoString) return '2026';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '2026';
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function extractDomain(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const HEX_PALETTES = [
  { bg: '#F59E0B', fg: '#1F170E' },
  { bg: '#E07A00', fg: '#FFFDF8' },
  { bg: '#D97706', fg: '#FFFDF8' },
  { bg: '#F5B700', fg: '#1F170E' },
  { bg: '#B45309', fg: '#FFFDF8' },
  { bg: '#CA8A04', fg: '#1F170E' },
  { bg: '#EA580C', fg: '#FFFDF8' },
];

export function getHexPalette(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return HEX_PALETTES[Math.abs(hash) % HEX_PALETTES.length];
}
