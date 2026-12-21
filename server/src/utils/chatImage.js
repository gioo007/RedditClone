import { ApiError } from './ApiError.js';

export const MAX_CHAT_IMAGE_BYTES = 500 * 1024;

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function detectImageType(buffer) {
  if (buffer.subarray(0, 3).equals(JPEG_START)) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(PNG_START)) return 'image/png';
  const isWebp =
    buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP';
  return isWebp ? 'image/webp' : null;
}

export function decodeChatImage(base64) {
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_CHAT_IMAGE_BYTES) throw ApiError.badRequest('The image is too large');
  const mimeType = detectImageType(data);
  if (!mimeType) throw ApiError.badRequest('Only JPG, PNG and WebP images can be sent');
  return { data, mimeType };
}
