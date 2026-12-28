// Photos of the cards that are not published yet (docs/07_sincronizacion.md, "Imágenes de las tarjetas"). A card names its
// `photo`; when it is sent, the photo goes first and the card also takes the `imageId` the server gave it.
import { ApiError } from '../api/client';
import { withDeadline } from '../api/decks';
import { imagesApi } from '../api/images';
import type { SyncDatabase } from '../sync/database';
import { saveImage } from './files';
import type { AccountCall } from './index';
import { keepPhotos, photoUri, readPhoto } from './photoFiles';

export { photoUri };

/** For one photo of up to 1 MB with a slow connection. */
const UPLOAD_WAIT_MS = 60_000;
export const PHOTO_GONE = 'La foto ya no está en este teléfono: elígela de nuevo.';
const NOT_SENT = 'No pudimos enviar la foto de una tarjeta. Corrige la que está marcada.';

type PhotoCard = { photo?: string; imageId?: string };
type Owner = { userId: number; institutionId: number };

/** Sent since the application opened: a new try does not send them again. */
const sent = new Map<string, string>();

async function upload(call: AccountCall, { userId, institutionId }: Owner, photo: string): Promise<string> {
  const known = sent.get(photo);
  if (known) return known;
  const file = await readPhoto(userId, photo);
  if (!file) throw new ApiError(400, 'PHOTO_GONE', PHOTO_GONE);
  const { image } = await withDeadline(call((token) => imagesApi.upload(token, institutionId, file), userId), UPLOAD_WAIT_MS);
  // The card will name it: it is already on the phone. If it cannot be kept, it is downloaded like the others.
  await saveImage(userId, image.imageId, file).catch(() => undefined);
  sent.set(photo, image.imageId);
  return image.imageId;
}

/** The cards with the `imageId` of their photos; the same array when there was nothing to send. */
export async function uploadPhotos<C extends PhotoCard>(call: AccountCall, owner: Owner, cards: C[]): Promise<C[]> {
  const result = [...cards];
  let any = false;
  for (const [i, card] of cards.entries()) {
    if (!card.photo || card.imageId) continue;
    try {
      result[i] = { ...card, imageId: await upload(call, owner, card.photo) };
      any = true;
    } catch (err) {
      if (!(err instanceof ApiError) || ![400, 413, 415].includes(err.status)) throw err;
      // It is the photo: said as the server says what is wrong with a card.
      throw new ApiError(err.status, err.code, NOT_SENT, { [`cards.${i}.imageId`]: `Tarjeta ${i + 1}: ${err.message}` });
    }
  }
  return any ? result : cards;
}

/** The server deletes after a day the images no card uses. Whether that is the error, and the photo can be sent again. */
export const uploadExpired = (err: unknown, cards: PhotoCard[]) =>
  err instanceof ApiError && cards.some((card, i) => card.photo && card.imageId && `cards.${i}.imageId` in err.fields);

export const forgetUploads = <C extends PhotoCard>(cards: C[]): C[] =>
  cards.map((card) => {
    if (!card.photo) return card;
    sent.delete(card.photo);
    return { ...card, imageId: undefined };
  });

/** Forms open: their photos may not be written in the database yet. */
let forms = 0;
export function holdPhotos(): () => void {
  forms += 1;
  return () => {
    forms -= 1;
  };
}

/** Deletes the photos of the account that no draft nor saved edit uses. */
export async function tidyPhotos(db: SyncDatabase, userId: number): Promise<void> {
  const rows = await db.getAllAsync<{ payload_json: string }>("SELECT payload_json FROM pending_change WHERE table_name = 'deck' AND user_id = ?", [userId]);
  if (forms > 0) return;
  keepPhotos(userId, new Set(rows.flatMap((row) => [...row.payload_json.matchAll(/"photo":"([^"]+)"/g)].map(([, photo]) => photo))));
}
