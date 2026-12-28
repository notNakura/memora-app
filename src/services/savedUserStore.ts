// Who is signed in, kept in encrypted storage so the application opens without a connection (RNF-01). It is deleted when the
// session ends. In pieces, because each value of expo-secure-store should stay under 2048 bytes.
import type { User } from './api/client';
import { secureItem, type SecureItem } from './secureItem';

export type SavedUserStore = {
  get(): Promise<User | null>;
  set(user: User): Promise<void>;
  clear(): Promise<void>;
};

/** A character takes at most 3 bytes. */
const PIECE = 600;
const KEY = 'memora.sessionUser';

export function createSavedUserStore(itemOf: (key: string) => SecureItem = secureItem): SavedUserStore {
  const head = itemOf(KEY);
  const piece = (i: number) => itemOf(`${KEY}.${i}`);
  /** One at a time, in order: clearing after saving leaves nothing. */
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work);
    last = next.catch(() => undefined);
    return next;
  };
  /** The head goes first: without it, the pieces count for nothing. */
  const drop = async () => {
    const count = Number(await head.get());
    await head.clear();
    return count;
  };
  return {
    get: () =>
      inOrder(async () => {
        const count = Number(await head.get());
        if (!count) return null;
        const pieces = await Promise.all(Array.from({ length: count }, (_, i) => piece(i).get()));
        return pieces.includes(null) ? null : (JSON.parse(pieces.join('')) as User);
      }),
    set: (user) =>
      inOrder(async () => {
        const text = JSON.stringify(user);
        const before = await drop();
        const count = Math.ceil(text.length / PIECE);
        for (let i = 0; i < count; i++) await piece(i).set(text.slice(i * PIECE, (i + 1) * PIECE));
        for (let i = count; i < before; i++) await piece(i).clear();
        await head.set(String(count));
      }),
    clear: () =>
      inOrder(async () => {
        const before = await drop();
        for (let i = 0; i < before; i++) await piece(i).clear();
      }),
  };
}

export const savedUserStore = createSavedUserStore();
