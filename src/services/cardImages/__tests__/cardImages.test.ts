/**
 * @jest-environment node
 */
// The images of the phone with the real local schema and real files; only the server is fake.
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../api/client';
import { openNodeDb, seedTwoInstitutions } from '../../sync/__fixtures__/nodeDb';
import { allFiles, emptyPhone } from '../__fixtures__/phoneFiles';

jest.mock('expo-file-system', () => jest.requireActual('../__fixtures__/phoneFiles'));

import { fetchImage, forgetOtherAccounts, holdImage, imageUri, onImageSaved, syncImages } from '..';

const LUIS = 3;
const ANA = 4;
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
const call = <T,>(fn: (token: string) => Promise<T>, userId: number) => fn(`token-${userId}`);

let phone: Awaited<ReturnType<typeof openNodeDb>>;
/** Image ids the server was asked for, in order. */
let asked: string[];
let answer: (imageId: string) => Promise<Response>;
const image = async (type = 'image/jpeg') => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': type } });
const refusal = async (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: 'x' } }), { status });

/** The cards of the phone after a pull: one for each image. */
function cards(...images: string[]) {
  phone.raw.exec('PRAGMA foreign_keys = OFF; DELETE FROM card;');
  for (const id of images) phone.raw.prepare("INSERT INTO card (deck_id, type, front, back, image_id, image_zones) VALUES (1, 'image_occlusion', 'a', 'b', ?, '[]')").run(id);
}
const sync = (userId = LUIS) => syncImages(phone.db, call, userId);

beforeEach(async () => {
  emptyPhone();
  forgetOtherAccounts(LUIS);
  asked = [];
  answer = () => image();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const imageId = String(url).split('/images/')[1];
    asked.push(imageId);
    return answer(imageId);
  });
  phone = await openNodeDb();
  seedTwoInstitutions(phone.raw);
});
afterEach(() => jest.restoreAllMocks());

it('downloads the images of the cards once, and deletes the ones no card uses any more', async () => {
  cards('a', 'b', 'b');
  answer = (id) => image(id === 'b' ? 'image/png' : undefined);
  await sync();
  expect(allFiles()).toEqual(['document/card-images/3/a.jpg', 'document/card-images/3/b.png']);
  expect(imageUri(LUIS, 'b')).toMatch(/^file:.*\/3\/b\.png$/);

  cards('b', 'c');
  await sync();
  expect(asked).toEqual(['a', 'b', 'c']);
  expect(allFiles()).toEqual(['document/card-images/3/b.png', 'document/card-images/3/c.jpg']);
});

it('an image on screen is not deleted until its last screen closes, also when no card of the phone uses it', async () => {
  const [question, preview] = [holdImage('seen'), holdImage('seen')];
  await fetchImage(call, LUIS, 'seen');
  await sync();
  question();
  await sync();
  expect(imageUri(LUIS, 'seen')).not.toBeNull();
  preview();
  await sync();
  expect(allFiles()).toEqual([]);
});

it('what an account downloaded cannot be opened from another, and is deleted when another one signs in', async () => {
  cards('a');
  await sync();
  expect(imageUri(ANA, 'a')).toBeNull();
  forgetOtherAccounts(LUIS);
  expect(imageUri(LUIS, 'a')).not.toBeNull();
  forgetOtherAccounts(ANA);
  expect(allFiles()).toEqual([]);
  await sync(ANA);
  expect(allFiles()).toEqual(['document/card-images/4/a.jpg']);
});

it('without a connection it stops, instead of waiting for each image, and the next sync goes on', async () => {
  cards('a', 'b', 'c', 'd', 'e');
  answer = async () => Promise.reject(new TypeError('Network request failed'));
  await sync();
  expect(asked.length).toBeLessThanOrEqual(2);
  answer = () => image();
  await sync();
  expect(allFiles()).toHaveLength(5);
});

it('goes on after an image the person can no longer see, but not when the server asks to wait', async () => {
  cards('a', 'b', 'c', 'd', 'e');
  answer = (id) => (id === 'a' ? refusal(404, 'IMAGE_NOT_FOUND') : image());
  await sync();
  expect(allFiles()).toHaveLength(4);
  emptyPhone();
  asked = [];
  answer = () => refusal(429, 'TOO_MANY_ATTEMPTS');
  await sync();
  expect(asked.length).toBeLessThanOrEqual(2);
  expect(allFiles()).toEqual([]);
});

it('a server that never answers does not leave it waiting forever', async () => {
  jest.useFakeTimers();
  try {
    answer = () => new Promise(() => undefined);
    const failed = expect(fetchImage(call, LUIS, 'a')).rejects.toEqual(offline());
    await jest.advanceTimersByTimeAsync(60_000);
    await failed;
    // It can be asked again, once the first one is taken for dead.
    await jest.advanceTimersByTimeAsync(120_000);
    answer = () => image();
    await expect(fetchImage(call, LUIS, 'a')).resolves.toMatch(/a\.jpg$/);
  } finally {
    jest.useRealTimers();
  }
});

describe('an image that takes more than a minute', () => {
  let arrive: () => Promise<void>;
  beforeEach(async () => {
    jest.useFakeTimers();
    cards('a');
    let finish: (res: Response) => void;
    answer = () => new Promise((resolve) => (finish = resolve));
    arrive = async () => {
      finish(await image());
      await jest.advanceTimersByTimeAsync(0);
    };
    const first = sync();
    await jest.advanceTimersByTimeAsync(60_000);
    // The sync goes on without it.
    await first;
  });
  afterEach(() => jest.useRealTimers());

  it('is kept when it arrives, and the next sync does not ask for it again', async () => {
    const next = sync();
    await jest.advanceTimersByTimeAsync(5_000);
    await arrive();
    await next;
    expect(asked).toEqual(['a']);
    expect(imageUri(LUIS, 'a')).not.toBeNull();
  });

  it('is not kept when another account signed in meanwhile', async () => {
    forgetOtherAccounts(ANA);
    await arrive();
    expect(allFiles()).toEqual([]);
  });
});

it('two cards waiting for the same image download it once, and both know when it arrives', async () => {
  const saved = jest.fn();
  const stop = onImageSaved(saved);
  const [one, other] = await Promise.all([fetchImage(call, LUIS, 'a'), fetchImage(call, LUIS, 'a')]);
  expect(one).toBe(other);
  expect(asked).toEqual(['a']);
  expect(saved).toHaveBeenCalledTimes(1);
  stop();
});
