import { getPublicImage } from '../services/image.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export const getImage = asyncHandler(async (req, res) => {
  const image = await getPublicImage(req.params.id);
  const audience = image.post ? 'private' : 'public';
  res.set({
    'Content-Type': image.mimeType,
    'Cache-Control': `${audience}, max-age=${ONE_YEAR_SECONDS}, immutable`,
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.status(200).send(image.data);
});
