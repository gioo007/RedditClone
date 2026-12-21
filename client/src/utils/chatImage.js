export const CHAT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const TARGET_IMAGE_BYTES = 300 * 1024;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const QUALITIES = [0.82, 0.7, 0.55];
const MAX_SIDES = [1600, 1280, 960, 640, 400];

export function fitWithin(width, height, maxWidth, maxHeight = maxWidth) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function checkImageFile(file) {
  if (!CHAT_IMAGE_TYPES.includes(file.type)) return 'Only JPG, PNG or WebP images are supported.';
  if (file.size > MAX_SOURCE_BYTES) return 'This image is too large. Choose one under 25 MB.';
  return null;
}

export async function shrinkImage({ width, height, encode, targetBytes = TARGET_IMAGE_BYTES }) {
  for (const side of MAX_SIDES) {
    const size = fitWithin(width, height, side);
    for (const quality of QUALITIES) {
      const blob = await encode({ ...size, quality });
      if (blob.size <= targetBytes) return { blob, ...size };
    }
  }
  throw new Error('The image could not be made small enough');
}

export function imageSrc({ mimeType, data }) {
  return `data:${mimeType};base64,${data}`;
}

export function imageKey(message) {
  return `${message.sender}:${message.clientId}`;
}

export function previewText(message) {
  if (!message.image) return message.body;
  return `📷 ${message.body || 'Photo'}`;
}

export function createImageCache(maxItems = 60) {
  const items = new Map();

  function put(key, value) {
    items.delete(key);
    items.set(key, value);
    if (items.size > maxItems) items.delete(items.keys().next().value);
  }

  return {
    put,
    load(key, fetchImage) {
      const known = items.get(key);
      if (known) {
        put(key, known);
        return known;
      }
      const pending = fetchImage().catch((err) => {
        if (items.get(key) === pending) items.delete(key);
        throw err;
      });
      put(key, pending);
      return pending;
    },
  };
}

export const chatImageCache = createImageCache();

export function drawJpeg(bitmap, { width, height, quality, area }) {
  const from = area || { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, from.x, from.y, from.width, from.height, 0, 0, width, height);
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The image could not be encoded'))),
      'image/jpeg',
      quality
    );
  });
}

export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function prepareChatImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const { blob, width, height } = await shrinkImage({
      width: bitmap.width,
      height: bitmap.height,
      encode: (options) => drawJpeg(bitmap, options),
    });
    return { mimeType: blob.type, data: await toBase64(blob), width, height };
  } finally {
    bitmap.close();
  }
}
