/**
 * @jest-environment node
 */
// Choosing a photo with real files; the camera, the gallery and the reduction are fake.
import { phoneCamera, picker, resetCamera } from '../__fixtures__/phoneCamera';
import { allFiles, emptyPhone } from '../__fixtures__/phoneFiles';

jest.mock('expo-file-system', () => jest.requireActual('../__fixtures__/phoneFiles'));
jest.mock('expo-image-picker', () => jest.requireActual('../__fixtures__/phoneCamera').picker);
jest.mock('expo-image-manipulator', () => jest.requireActual('../__fixtures__/phoneCamera').manipulator);
jest.mock('expo-crypto', () => ({ randomUUID: () => 'p1' }));

import { savePhoto } from '../photoFiles';
import { MAX_IMAGE_BYTES, PHOTO_TEXTS, pickPhoto } from '../pickPhoto';

const LUIS = 3;
beforeEach(() => {
  emptyPhone();
  resetCamera();
  jest.clearAllMocks();
});

it('keeps only the reduced photo, in the folder of the account, and never asks for the gallery', async () => {
  expect(await pickPhoto('library', LUIS)).toBe('p1.jpg');
  expect(allFiles()).toEqual(['document/card-drafts/3/p1.jpg']);
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
});

it('reduces it more until the server takes it', async () => {
  phoneCamera.sizeOf = (side) => (side > 1200 ? MAX_IMAGE_BYTES + 1 : MAX_IMAGE_BYTES);
  expect(await pickPhoto('library', LUIS)).toBe('p1.jpg');
  expect(phoneCamera.tries).toEqual(['jpeg 1600 0.8', 'jpeg 1600 0.6', 'jpeg 1200 0.6']);
  expect(allFiles()).toEqual(['document/card-drafts/3/p1.jpg']);
});

it('a PNG stays as PNG when it is light', async () => {
  phoneCamera.chosen = { mimeType: 'image/png' };
  expect(await pickPhoto('library', LUIS)).toBe('p1.png');
  phoneCamera.sizeOf = (_, format) => (format === 'png' ? MAX_IMAGE_BYTES + 1 : 10);
  expect(await pickPhoto('library', LUIS)).toBe('p1.jpg');
});

it('asks for the camera when it is going to be used, and says what to do without it', async () => {
  phoneCamera.allowed = false;
  await expect(pickPhoto('camera', LUIS)).rejects.toMatchObject({ message: PHOTO_TEXTS.cameraDenied, settings: true });
  expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  phoneCamera.allowed = true;
  expect(await pickPhoto('camera', LUIS)).toBe('p1.jpg');
  picker.launchCameraAsync.mockRejectedValueOnce(new Error('no camera'));
  await expect(pickPhoto('camera', LUIS)).rejects.toMatchObject({ message: PHOTO_TEXTS.noCamera, settings: false });
});

it('says why it cannot be used, and leaves no copies', async () => {
  phoneCamera.chosen = null;
  expect(await pickPhoto('library', LUIS)).toBeNull();
  resetCamera();
  phoneCamera.sizeOf = () => MAX_IMAGE_BYTES + 1;
  await expect(pickPhoto('library', LUIS)).rejects.toMatchObject({ message: PHOTO_TEXTS.tooLarge });
  phoneCamera.isBroken = true;
  await expect(pickPhoto('library', LUIS)).rejects.toMatchObject({ message: PHOTO_TEXTS.unreadable });
  expect(allFiles()).toEqual([]);
  await expect(savePhoto(LUIS, 'x.jpg', 'file:///does/not/exist')).rejects.toThrow();
});
