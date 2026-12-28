// The browser build has no files: the photos last until the page is closed.
import type { DownloadedFile } from '../api/client';

const photos = new Map<string, Blob>();
const uris = new Map<string, string>();
const keyOf = (userId: number, photo: string) => `${userId}/${photo}`;
const read = async (uri: string) => (await fetch(uri)).blob();

export const sizeOf = async (uri: string): Promise<number> => (await read(uri)).size;

export const forgetCopy = (uri: string) => URL.revokeObjectURL(uri);

export async function savePhoto(userId: number, photo: string, uri: string): Promise<void> {
  const blob = await read(uri);
  photos.set(keyOf(userId, photo), blob);
  uris.set(keyOf(userId, photo), URL.createObjectURL(blob));
}

export const photoUri = (userId: number, photo: string): string | null => uris.get(keyOf(userId, photo)) ?? null;

export async function readPhoto(userId: number, photo: string): Promise<DownloadedFile | null> {
  const blob = photos.get(keyOf(userId, photo));
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type } : null;
}

export function keepPhotos(userId: number, keep: ReadonlySet<string>) {
  for (const [key, uri] of uris) {
    const [owner, photo] = key.split('/');
    if (owner !== String(userId) || keep.has(photo)) continue;
    URL.revokeObjectURL(uri);
    uris.delete(key);
    photos.delete(key);
  }
}
