// Files of the card images on the phone. Each account has its own folder: what one person downloaded cannot be opened from
// another account. The images never change, so a file that exists is the good one. On the web: files.web.ts.
import { Directory, File, Paths } from 'expo-file-system';
import type { DownloadedFile } from '../api/client';

const ROOT = 'card-images';
const folderOf = (userId: number) => new Directory(Paths.document, ROOT, String(userId));
const EXTENSIONS = ['jpg', 'png'];

export function imageUri(userId: number, imageId: string): string | null {
  const files = EXTENSIONS.map((extension) => new File(folderOf(userId), `${imageId}.${extension}`));
  return files.find((file) => file.exists)?.uri ?? null;
}

export async function saveImage(userId: number, imageId: string, { bytes, type }: DownloadedFile): Promise<string> {
  const folder = folderOf(userId);
  folder.create({ intermediates: true, idempotent: true });
  const name = `${imageId}.${type === 'image/png' ? 'png' : 'jpg'}`;
  // Written apart: an application closed halfway must not leave half an image with the good name.
  const part = new File(Paths.cache, `${userId}-${name}`);
  await part.write(bytes);
  const file = new File(folder, name);
  await part.move(file, { overwrite: true });
  return file.uri;
}

/** Deletes the images of the account that are not in `keep`. */
export function keepImages(userId: number, keep: ReadonlySet<string>) {
  const folder = folderOf(userId);
  if (!folder.exists) return;
  for (const file of folder.list()) if (!keep.has(file.name.replace(/\.\w+$/, ''))) file.delete();
}

/** They are downloaded again when their account comes back. */
export function deleteOtherAccounts(userId: number) {
  const root = new Directory(Paths.document, ROOT);
  if (!root.exists) return;
  for (const folder of root.list()) if (folder.name !== String(userId)) folder.delete();
}
