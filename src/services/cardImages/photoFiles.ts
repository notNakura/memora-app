// Photos chosen for a card and not published yet. Each account has its own folder, which stays when another one signs in:
// its drafts wait for it. On the web: photoFiles.web.ts.
import { Directory, File, Paths } from 'expo-file-system';
import type { DownloadedFile } from '../api/client';

const folderOf = (userId: number) => new Directory(Paths.document, 'card-drafts', String(userId));

export const sizeOf = async (uri: string): Promise<number> => new File(uri).size;

/** Only the copies made for this application: never a file of the person. */
export function forgetCopy(uri: string) {
  try {
    if (uri.startsWith(Paths.cache.uri)) new File(uri).delete();
  } catch (err) {
    console.warn('The copy of a photo could not be deleted', err);
  }
}

/** Keeps the reduced photo with the name `photo`. */
export async function savePhoto(userId: number, photo: string, uri: string): Promise<void> {
  const folder = folderOf(userId);
  folder.create({ intermediates: true, idempotent: true });
  await new File(uri).move(new File(folder, photo));
}

export function photoUri(userId: number, photo: string): string | null {
  const file = new File(folderOf(userId), photo);
  return file.exists ? file.uri : null;
}

export async function readPhoto(userId: number, photo: string): Promise<DownloadedFile | null> {
  const file = new File(folderOf(userId), photo);
  return file.exists ? { bytes: await file.bytes(), type: photo.endsWith('.png') ? 'image/png' : 'image/jpeg' } : null;
}

/** Deletes the photos of the account that are not in `keep`. */
export function keepPhotos(userId: number, keep: ReadonlySet<string>) {
  const folder = folderOf(userId);
  if (!folder.exists) return;
  for (const file of folder.list()) if (!keep.has(file.name)) file.delete();
}
