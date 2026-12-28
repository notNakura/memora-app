// Card images on the phone (docs/07_sincronizacion.md, "Imágenes de las tarjetas"): they are downloaded after each sync,
// apart from it, so a slow or failed image never holds back nor fails the sync.
import { ApiError } from '../api/client';
import { imagesApi } from '../api/images';
import type { SyncDatabase } from '../sync/database';
import { deleteOtherAccounts, imageUri, keepImages, saveImage } from './files';
import { tidyPhotos } from './photos';
import { shareTransfers } from './transfers';

export { imageUri };

/** An API call in the session of that person; it fails in any other. */
export type AccountCall = <T>(fn: (accessToken: string) => Promise<T>, userId: number) => Promise<T>;

const AT_ONCE = 2;

const listeners = new Set<() => void>();
/** Tells that another image is on the phone; returns the unsubscribe function. */
export function onImageSaved(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const held = new Map<string, number>();
/** While it is on screen the cleaning leaves it alone, also when it is of a deck not downloaded; returns the release. */
export function holdImage(imageId: string): () => void {
  held.set(imageId, (held.get(imageId) ?? 0) + 1);
  return () => {
    const left = (held.get(imageId) ?? 1) - 1;
    if (left > 0) held.set(imageId, left);
    else held.delete(imageId);
  };
}

/** The last account that signed in: an image of another one that arrives late is not kept. */
let account: number | null = null;
const share = shareTransfers<string>();
/** Resolves to the address of the image on the phone. Asking twice for the same one downloads it once. */
export const fetchImage = (call: AccountCall, userId: number, imageId: string): Promise<string> =>
  share(`${userId}/${imageId}`, async () => {
    const file = await call((token) => imagesApi.download(token, imageId), userId);
    if (account !== null && account !== userId) throw new ApiError(401, 'SESSION_CHANGED', 'Another account signed in');
    const uri = await saveImage(userId, imageId, file);
    // The cards that wait for it, also when whoever asked no longer does.
    [...listeners].forEach((listener) => listener());
    return uri;
  });

/** Quietly: a file that cannot be deleted now is tried again the next time. */
function tidy(work: () => void) {
  try {
    work();
  } catch (err) {
    console.warn('Some card images could not be deleted', err);
  }
}

/** When an account signs in. */
export function forgetOtherAccounts(userId: number) {
  account = userId;
  tidy(() => deleteOtherAccounts(userId));
}

/**
 * Deletes the images and photos no card uses and downloads the missing ones. Call it after a pull of `userId`, when the cards of the
 * phone are theirs. It stops at the first failure that the other images would have too; the next sync goes on.
 */
export async function syncImages(db: SyncDatabase, call: AccountCall, userId: number): Promise<void> {
  const rows = await db.getAllAsync<{ image_id: string }>(
    'SELECT DISTINCT image_id FROM card WHERE image_id IS NOT NULL AND is_active ORDER BY card_id', [],
  );
  const wanted = rows.map((row) => row.image_id);
  tidy(() => keepImages(userId, new Set([...wanted, ...held.keys()])));
  await tidyPhotos(db, userId).catch((err) => console.warn('Some photos could not be deleted', err));
  const worker = async () => {
    for (let imageId = wanted.shift(); imageId; imageId = wanted.shift()) {
      if (imageUri(userId, imageId)) continue;
      try {
        await fetchImage(call, userId, imageId);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) wanted.length = 0;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
