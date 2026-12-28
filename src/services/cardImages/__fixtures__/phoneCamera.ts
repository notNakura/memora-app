// Test doubles of the camera, the gallery and the reduction of photos, over the files of phoneFiles (tests only).
import { File, Paths } from './phoneFiles';

export const phoneCamera = {
  /** What the person chooses; null when they close it without choosing. */
  chosen: { mimeType: 'image/jpeg' } as { mimeType: string } | null,
  allowed: true,
  /** Size in bytes of the photo written with that side and format. */
  sizeOf: (_side: number, _format: string) => 1000,
  /** The phone cannot read the photo. */
  isBroken: false,
  tries: [] as string[],
};
export function resetCamera() {
  Object.assign(phoneCamera, { chosen: { mimeType: 'image/jpeg' }, allowed: true, sizeOf: () => 1000, isBroken: false, tries: [] });
}

let last = 0;
const inCache = async (name: string, size: number) => {
  const file = new File(Paths.cache, name);
  await file.write(new Uint8Array(size).fill(++last));
  return file.uri;
};
const launch = async () =>
  phoneCamera.chosen ? { canceled: false, assets: [{ uri: await inCache(`original-${last}`, 5000), ...phoneCamera.chosen }] } : { canceled: true, assets: null };

export const picker = {
  launchImageLibraryAsync: jest.fn(launch),
  launchCameraAsync: jest.fn(launch),
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: phoneCamera.allowed })),
};
export const manipulator = {
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  ImageManipulator: {
    manipulate: (_uri: string, { maxWidth }: { maxWidth: number }) => ({
      renderAsync: async () => {
        if (phoneCamera.isBroken) throw new Error('not an image');
        return {
          release: () => undefined,
          saveAsync: async ({ compress, format }: { compress: number; format: string }) => {
            phoneCamera.tries.push(`${format} ${maxWidth} ${compress}`);
            return { uri: await inCache(`reduced-${last}`, phoneCamera.sizeOf(maxWidth, format)) };
          },
        };
      },
    }),
  },
};
