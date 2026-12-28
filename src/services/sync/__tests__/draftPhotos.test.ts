/**
 * @jest-environment node
 */
// Drafts with photos: the real local schema and real files; only the server is fake.
import { File, Paths, allFiles, emptyPhone } from '../../cardImages/__fixtures__/phoneFiles';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../api/client';

jest.mock('expo-file-system', () => jest.requireActual('../../cardImages/__fixtures__/phoneFiles'));

import { decksApi } from '../../api/decks';
import { imagesApi } from '../../api/images';
import { imageUri, syncImages } from '../../cardImages';
import { savePhoto } from '../../cardImages/photoFiles';
import { holdPhotos, PHOTO_GONE } from '../../cardImages/photos';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';
import { type DraftCard, listDrafts, readDraft, saveDraft } from '../deckDrafts';
import { syncNow } from '../syncNow';

const LUIS = { userId: 3, institutionId: 1 };
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
const zones = [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2, text: 'Núcleo' }];
const card = (photo: string): DraftCard => ({ type: 'image_occlusion', unitId: null, front: 'Célula', photo, zones });
const call = <T,>(fn: (token: string) => Promise<T>) => fn('tok');

let phone: Awaited<ReturnType<typeof openNodeDb>>;
let upload: jest.SpyInstance;
let create: jest.SpyInstance;
/** Another one for each test: what was sent is remembered while the application is open. */
let n = 0;
let photo: string;
let uploads: number;
beforeEach(async () => {
  jest.restoreAllMocks();
  emptyPhone();
  phone = await openNodeDb();
  seedTwoInstitutions(phone.raw);
  photo = await take();
  uploads = 0;
  upload = jest.spyOn(imagesApi, 'upload').mockImplementation(async () => ({ image: { imageId: `image-${++uploads}` } }));
  create = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 40 } });
});
async function take(userId = LUIS.userId) {
  const name = `photo-${++n}.jpg`;
  const file = new File(Paths.cache, name);
  await file.write(new Uint8Array([n]));
  await savePhoto(userId, name, file.uri);
  return name;
}
const save = (cards: DraftCard[], publish = true) =>
  saveDraft(phone.db, LUIS, 'd1', { deck: { name: 'Biología', subjectId: 1, visibility: 'private', cards }, publish, newId: () => 'client' });
const sync = () => syncNow({ db: phone.db, api: { push: jest.fn(), pull: async () => ({ cursor: 'c', tables: {} }) }, call, userId: 3, device: 'Android' });
const sentCards = () => create.mock.calls.map(([, , body]) => body.cards);

it('sends each photo once, before the deck, which names it by its image', async () => {
  await save([card(photo), card(photo)]);
  expect((await sync()).result).toBe('success');
  expect(upload.mock.calls).toEqual([['tok', 1, { bytes: new Uint8Array([n]), type: 'image/jpeg' }]]);
  const sent = { type: 'image_occlusion', unitId: null, front: 'Célula', imageId: 'image-1', zones };
  expect(sentCards()).toEqual([[sent, sent]]);
  // Already on the phone to review it, without downloading it.
  expect(imageUri(3, 'image-1')).not.toBeNull();
});

it('a photo that takes more than a minute is not sent again while it is still going up', async () => {
  await save([card(photo)]);
  jest.useFakeTimers();
  try {
    let finish: (sent: { image: { imageId: string } }) => void;
    upload.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const first = sync();
    await jest.advanceTimersByTimeAsync(61_000);
    expect(await first).toMatchObject({ offline: true, retry: true });
    const next = sync();
    await jest.advanceTimersByTimeAsync(5_000);
    finish!({ image: { imageId: 'slow' } });
    await jest.advanceTimersByTimeAsync(0);
    expect((await next).result).toBe('success');
    expect(upload).toHaveBeenCalledTimes(1);
    expect(sentCards()[0].map((c: DraftCard) => c.imageId)).toEqual(['slow']);
  } finally {
    jest.useRealTimers();
  }
});

it('without a connection it waits, can still be opened, and does not send twice what did arrive', async () => {
  const other = await take();
  await save([card(photo), card(other)]);
  upload.mockResolvedValueOnce({ image: { imageId: 'first' } }).mockRejectedValueOnce(offline());
  expect(await sync()).toMatchObject({ offline: true, retry: true });
  expect(create).not.toHaveBeenCalled();
  expect(await readDraft(phone.db, LUIS, 'd1')).toMatchObject({ sent: false, rejected: null });
  await sync();
  expect(upload).toHaveBeenCalledTimes(3);
  expect(sentCards()[0].map((c: DraftCard) => c.imageId)).toEqual(['first', 'image-1']);
});

it('sends the photo again when the server no longer has it, and only once', async () => {
  const gone = () => new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { 'cards.0.imageId': 'Tarjeta 1: no encontramos su imagen: súbela de nuevo.' });
  await save([{ ...card(photo), imageId: 'expired' }]);
  create.mockRejectedValueOnce(gone());
  await sync();
  expect(sentCards().map(([c]) => c.imageId)).toEqual(['expired', 'image-1']);
  expect(await listDrafts(phone.db, LUIS)).toEqual([]);

  create.mockRejectedValue(gone());
  await save([{ ...card(photo), imageId: 'expired' }]);
  await sync();
  expect(create).toHaveBeenCalledTimes(4);
  expect(await listDrafts(phone.db, LUIS)).toMatchObject([{ status: 'rejected' }]);
});

it('after sending the photo again, a server that fails does not leave the draft as if it might be published', async () => {
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'x', { 'cards.0.imageId': 'x' })).mockRejectedValueOnce(new ApiError(503, 'DOWN', 'x'));
  await save([{ ...card(photo), imageId: 'expired' }]);
  expect(await sync()).toMatchObject({ retry: true });
  expect(await readDraft(phone.db, LUIS, 'd1')).toMatchObject({ sent: false, rejected: null });
});

it.each([
  ['the photo is not on the phone', async () => emptyPhone(), PHOTO_GONE],
  ['the server does not take it', async () => upload.mockRejectedValueOnce(new ApiError(400, 'IMAGE_INVALID', 'No es una imagen.')), 'No es una imagen.'],
])('says which card has the problem when %s, and keeps the draft', async (_, prepare, reason) => {
  await save([{ type: 'basic', unitId: null, front: 'a', back: 'b', options: [] }, card(photo)]);
  await prepare();
  expect((await sync()).rejected).toBe(1);
  expect(create).not.toHaveBeenCalled();
  expect((await readDraft(phone.db, LUIS, 'd1'))?.rejected?.fields).toEqual({ 'cards.1.imageId': `Tarjeta 2: ${reason}` });
  expect(await listDrafts(phone.db, LUIS)).toMatchObject([{ status: 'rejected', reason: `Tarjeta 2: ${reason}` }]);
});

it('says that there is no room for more photos', async () => {
  upload.mockRejectedValueOnce(new ApiError(409, 'IMAGE_QUOTA', 'Ya no tienes espacio para más imágenes.'));
  await save([card(photo)]);
  await sync();
  expect(await listDrafts(phone.db, LUIS)).toMatchObject([{ status: 'rejected', reason: 'Ya no tienes espacio para más imágenes.' }]);
});

it('deletes the photos no draft uses, but not the ones of an open form nor of another account', async () => {
  const [unused, ofAna] = [await take(), await take(4)];
  await save([card(photo)], false);
  const close = holdPhotos();
  await syncImages(phone.db, call, 3);
  expect(allFiles()).toHaveLength(3);
  close();
  await syncImages(phone.db, call, 3);
  expect(allFiles()).toEqual([`document/card-drafts/3/${photo}`, `document/card-drafts/4/${ofAna}`]);
  expect(unused).not.toBe(photo);
});
