// The browser build has no files: the images last until the page is closed.
import type { DownloadedFile } from '../api/client';

const images = new Map<string, string>();
const keyOf = (userId: number, imageId: string) => `${userId}/${imageId}`;

export const imageUri = (userId: number, imageId: string): string | null => images.get(keyOf(userId, imageId)) ?? null;

export async function saveImage(userId: number, imageId: string, { bytes, type }: DownloadedFile): Promise<string> {
  const uri = URL.createObjectURL(new Blob([bytes], { type }));
  images.set(keyOf(userId, imageId), uri);
  return uri;
}

function deleteWhere(isGone: (userId: string, imageId: string) => boolean) {
  for (const [key, uri] of images) {
    const [userId, imageId] = key.split('/');
    if (!isGone(userId, imageId)) continue;
    URL.revokeObjectURL(uri);
    images.delete(key);
  }
}

export const keepImages = (userId: number, keep: ReadonlySet<string>) =>
  deleteWhere((owner, imageId) => owner === String(userId) && !keep.has(imageId));

export const deleteOtherAccounts = (userId: number) => deleteWhere((owner) => owner !== String(userId));
