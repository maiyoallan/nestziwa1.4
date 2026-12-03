import sharp from 'sharp';

export const MAX_PROFILE_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_INPUT_DIMENSION = 8000;

function imageError(message) {
  return Object.assign(new Error(message), { name: 'ProfileImageError' });
}

export async function normalizeProfileImage(data, label = 'profile picture') {
  if (!Buffer.isBuffer(data) || data.length === 0 || data.length > MAX_PROFILE_IMAGE_BYTES) {
    throw imageError(`The ${label} must be non-empty and smaller than 3 MB.`);
  }

  try {
    const image = sharp(data, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const metadata = await image.metadata();
    if (!['png','jpeg','webp'].includes(metadata.format || '') || !metadata.width || !metadata.height) {
      throw imageError(`Upload a valid PNG, JPG, or WebP ${label}.`);
    }
    if (metadata.width > MAX_INPUT_DIMENSION || metadata.height > MAX_INPUT_DIMENSION) {
      throw imageError(`The ${label} dimensions are too large.`);
    }

    const normalized = await image.rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    return { data: normalized, mimeType: 'image/webp' };
  } catch (error) {
    if (error?.name === 'ProfileImageError') throw error;
    throw imageError(`The ${label} is malformed or could not be decoded.`);
  }
}
