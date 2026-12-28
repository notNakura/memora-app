// Image of a card with covered zones (RF-05). The measures go from 0 to 1, in proportion to the image as it is seen.
import type { Zone } from '../../services/api/decks';

export type CardPicture = { imageId: string; zones: Zone[] };

/** Null when the card has no image, also when an older server does not send it. */
export const pictureOf = ({ imageId, zones }: { imageId?: string | null; zones?: Zone[] }): CardPicture | null =>
  imageId && zones?.length ? { imageId, zones } : null;

/** From the columns of the local table `card`. */
export const localPicture = (imageId: string | null, zones: string | null) =>
  pictureOf({ imageId, zones: JSON.parse(zones ?? '[]') as Zone[] });

/** What a screen reader says of the image. While the zones are covered it never tells what is under them. */
export const pictureLabel = (count: number, revealed: boolean) => {
  if (count === 0) return 'Imagen sin zonas marcadas';
  return `Imagen con ${count === 1 ? '1 zona' : `${count} zonas`} ${revealed ? (count === 1 ? 'destapada' : 'destapadas') : count === 1 ? 'tapada' : 'tapadas'}`;
};
