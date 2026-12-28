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

/** Smaller than this, of the side of the image, it is hard to touch. The server takes from 0.01. */
export const MIN_SIDE = 0.04;
const between = (value: number, min: number, max: number) => Math.round(Math.min(Math.max(value, min), max) * 10_000) / 10_000;

/** Always inside the image. */
export const moved = <Z extends Zone>(zone: Z, dx: number, dy: number): Z => ({
  ...zone,
  x: between(zone.x + dx, 0, 1 - zone.width),
  y: between(zone.y + dy, 0, 1 - zone.height),
});
/** From its bottom right corner. */
export const resized = <Z extends Zone>(zone: Z, dx: number, dy: number): Z => ({
  ...zone,
  width: between(zone.width + dx, Math.min(MIN_SIDE, zone.width), 1 - zone.x),
  height: between(zone.height + dy, Math.min(MIN_SIDE, zone.height), 1 - zone.y),
});
/** In the middle, and lower than the one before so they do not cover each other. */
export const newZone = (count: number): Zone => ({ x: 0.35, y: between(0.1 + 0.15 * (count % 6), 0, 0.88), width: 0.3, height: 0.12, text: '' });

/** The sign stays with its number. */
const percent = (value: number) => `${Math.round(value * 100)}\u00a0%`;
/** So its place is known without seeing it. */
export const placeOf = ({ x, y, width, height }: Zone) =>
  `A ${percent(x)} del borde izquierdo y a ${percent(y)} del borde de arriba. Mide ${percent(width)} de ancho y ${percent(height)} de alto.`;
