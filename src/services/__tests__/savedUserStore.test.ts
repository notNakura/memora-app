import type { User } from '../api/client';
import { createSavedUserStore } from '../savedUserStore';

jest.mock('expo-secure-store', () => ({}));

const items = new Map<string, string>();
/** Fails after writing this many values, as if the application closed. */
let writesLeft = Infinity;
const store = createSavedUserStore((key) => ({
  get: async () => items.get(key) ?? null,
  set: async (value) => {
    if (writesLeft-- <= 0) throw new Error('closed');
    items.set(key, value);
  },
  clear: async () => void items.delete(key),
}));
const user = (institutions: number) =>
  ({ id: 3, firstNames: 'Ñandú', memberships: Array.from({ length: institutions }, (_, i) => ({ institutionId: i, institutionName: 'Educación Básica' })) }) as unknown as User;

beforeEach(() => {
  items.clear();
  writesLeft = Infinity;
});

it('keeps a person of many institutions in values the phone accepts, and a shorter one leaves nothing of the longer', async () => {
  await store.set(user(60));
  expect(Math.max(...[...items.values()].map((value) => Buffer.byteLength(value)))).toBeLessThan(2048);
  expect(await store.get()).toEqual(user(60));
  await store.set(user(1));
  expect(await store.get()).toEqual(user(1));
  expect(items.size).toBe(2);
  await Promise.all([store.set(user(60)), store.clear()]);
  expect([...items]).toEqual([]);
});

it('half a person is nobody', async () => {
  await store.set(user(60));
  writesLeft = 2;
  await expect(store.set(user(50))).rejects.toThrow('closed');
  expect(await store.get()).toBeNull();
  writesLeft = Infinity;
  await store.clear();
  expect([...items]).toEqual([]);
});
