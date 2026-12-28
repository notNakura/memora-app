// Chooses or takes the photo of a card and reduces it on the phone, before it is saved or sent. Writing it again also
// turns it as it is seen and leaves out what the camera adds, such as the place where it was taken.
import { randomUUID } from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { forgetCopy, savePhoto, sizeOf } from './photoFiles';

/** What the server takes for each image. */
export const MAX_IMAGE_BYTES = 1024 * 1024;

export const PHOTO_TEXTS = {
  cameraDenied: 'Memora no tiene permiso para usar la cámara. Puedes permitirlo en los ajustes del teléfono o elegir una foto de tu galería.',
  noCamera: 'No pudimos abrir la cámara. Puedes elegir una foto de tu galería.',
  noLibrary: 'No pudimos abrir tu galería. Intenta de nuevo o toma una foto.',
  unreadable: 'No pudimos usar esa foto. Elige otra.',
  tooLarge: 'Esa foto tiene demasiado detalle y no pudimos reducirla. Elige otra o recórtala.',
  notSaved: 'No pudimos guardar la foto. Revisa si queda espacio libre en el teléfono.',
};

/** Its message is for the person. */
export class PhotoError extends Error {
  constructor(
    message: string,
    /** The person can allow the camera there. */
    readonly settings = false,
  ) {
    super(message);
  }
}

/** Longest side in pixels and quality, from the best one: it stops at the first that fits. */
const TRIES = [[1600, 0.8], [1600, 0.6], [1200, 0.6], [800, 0.5]] as const;

/** Address of the reduced copy. */
async function reduce(uri: string, isPng: boolean): Promise<{ uri: string; extension: 'jpg' | 'png' }> {
  // A drawing in PNG is lighter and sharper as PNG, and keeps its transparent parts.
  const tries = [...(isPng ? [[1600, 1, 'png'] as const] : []), ...TRIES.map((t) => [...t, 'jpg'] as const)];
  for (const [side, compress, extension] of tries) {
    const image = await ImageManipulator.manipulate(uri, { maxWidth: side, maxHeight: side }).renderAsync();
    try {
      const copy = await image.saveAsync({ compress, format: extension === 'png' ? SaveFormat.PNG : SaveFormat.JPEG });
      if ((await sizeOf(copy.uri)) <= MAX_IMAGE_BYTES) return { uri: copy.uri, extension };
      forgetCopy(copy.uri);
    } finally {
      image.release();
    }
  }
  throw new PhotoError(PHOTO_TEXTS.tooLarge);
}

export type PhotoSource = 'camera' | 'library';

async function choose(source: PhotoSource) {
  const options = { mediaTypes: ['images' as const], quality: 1, exif: false };
  if (source === 'library') {
    // The phone shows its own gallery and gives only what is chosen: it needs no permission.
    return launchImageLibraryAsync(options).catch(() => {
      throw new PhotoError(PHOTO_TEXTS.noLibrary);
    });
  }
  const permission = await requestCameraPermissionsAsync();
  if (!permission.granted) throw new PhotoError(PHOTO_TEXTS.cameraDenied, true);
  return launchCameraAsync(options).catch(() => {
    throw new PhotoError(PHOTO_TEXTS.noCamera);
  });
}

/** Name of the photo, already saved on the phone; null when the person chose none. Rejects with a PhotoError. */
export async function pickPhoto(source: PhotoSource, userId: number): Promise<string | null> {
  const chosen = await choose(source);
  if (chosen.canceled) return null;
  const [asset] = chosen.assets;
  try {
    const copy = await reduce(asset.uri, asset.mimeType === 'image/png').catch((err) => {
      throw err instanceof PhotoError ? err : new PhotoError(PHOTO_TEXTS.unreadable);
    });
    const photo = `${randomUUID()}.${copy.extension}`;
    try {
      await savePhoto(userId, photo, copy.uri);
    } catch {
      forgetCopy(copy.uri);
      throw new PhotoError(PHOTO_TEXTS.notSaved);
    }
    return photo;
  } finally {
    forgetCopy(asset.uri);
  }
}
