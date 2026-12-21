import { API_BASE_URL } from '../api/httpClient.js';
import { drawJpeg, fitWithin, shrinkImage, toBase64 } from './chatImage.js';

export const AVATAR_SIDE = 256;
const AVATAR_QUALITY = 0.85;
const BANNER_RATIO = 4;

export function imageFromClipboard(clipboardData) {
  const file = Array.from(clipboardData?.files || []).find((f) => f.type.startsWith('image/'));
  if (!file) return null;
  const text = clipboardData.getData('text/plain').trim();
  return !text || text === file.name ? file : null;
}

export function fileFromDrop(dataTransfer) {
  const files = Array.from(dataTransfer?.files || []);
  return files.find((f) => f.type.startsWith('image/')) || files[0] || null;
}

export function isBehindDialog() {
  return Boolean(document.querySelector('[role="dialog"]'));
}

export function centerCrop(width, height, ratio = 1) {
  const cropWidth = Math.max(1, Math.round(Math.min(width, height * ratio)));
  const cropHeight = Math.max(1, Math.round(Math.min(height, width / ratio)));
  return {
    x: Math.floor((width - cropWidth) / 2),
    y: Math.floor((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

export function resolveImageUrl(url, apiBase = API_BASE_URL) {
  if (!url?.startsWith('/api/images/')) return url || '';
  return `${apiBase.replace(/\/$/, '')}${url.slice('/api'.length)}`;
}

export async function prepareAvatarImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const area = centerCrop(bitmap.width, bitmap.height);
    const size = fitWithin(area.width, area.height, AVATAR_SIDE);
    const blob = await drawJpeg(bitmap, { ...size, quality: AVATAR_QUALITY, area });
    return { mimeType: blob.type, data: await toBase64(blob), ...size };
  } finally {
    bitmap.close();
  }
}

export async function prepareBannerImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const area = centerCrop(bitmap.width, bitmap.height, BANNER_RATIO);
    const { blob, width, height } = await shrinkImage({
      width: area.width,
      height: area.height,
      encode: (options) => drawJpeg(bitmap, { ...options, area }),
    });
    return { mimeType: blob.type, data: await toBase64(blob), width, height };
  } finally {
    bitmap.close();
  }
}
