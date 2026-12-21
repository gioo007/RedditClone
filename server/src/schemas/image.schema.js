import { MAX_CHAT_IMAGE_BYTES } from '../utils/chatImage.js';
import { z } from './middleware/validate.js';

export const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4;

export const uploadedImageSchema = z.object({
  data: z.string().min(1).max(MAX_IMAGE_BASE64_LENGTH, 'The image is too large'),
});
