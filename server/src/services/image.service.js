import { Post, UploadedImage } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeChatImage } from '../utils/chatImage.js';

const IMAGE_PATH = /^\/api\/images\/([a-f0-9]{24})$/;

export function imagePath(id) {
  return `/api/images/${id}`;
}

function imageIdFrom(path) {
  return IMAGE_PATH.exec(path || '')?.[1] ?? null;
}

export async function storeImage({ owner, post = null, data }) {
  const image = await UploadedImage.create({ owner, post, ...decodeChatImage(data) });
  return imagePath(image._id);
}

export async function deleteImageAt(path, owner) {
  const id = imageIdFrom(path);
  if (id) await UploadedImage.deleteOne({ _id: id, owner });
}

export async function deletePostImages(postId) {
  await UploadedImage.deleteMany({ post: postId });
}

export async function readImageAt(path) {
  const id = imageIdFrom(path);
  const image = id ? await UploadedImage.findById(id) : null;
  return image ? { mimeType: image.mimeType, data: image.data.toString('base64') } : null;
}

export async function getPublicImage(id) {
  const image = await UploadedImage.findById(id);
  if (!image) throw ApiError.notFound('Image not found');
  if (image.post) {
    const visible = await Post.exists({ _id: image.post, isDeleted: false, isRemoved: false });
    if (!visible) throw ApiError.notFound('Image not found');
  }
  return image;
}
