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
  /** Pieces kept, counted one by one: if the application closed halfway, the head does not know. */
  const kept = async () => {
    let count = 0;
    while ((await piece(count).get()) !== null) count++;
    return count;
  };
  /** From the last one, so that what an interruption leaves can still be counted. */
  const dropPieces = async (from: number, to: number) => {
    for (let i = to - 1; i >= from; i--) await piece(i).clear();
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
        const count = Math.ceil(text.length / PIECE);
        // The head goes first: without it, the pieces count for nothing.
        await head.clear();
        const before = await kept();
        for (let i = 0; i < count; i++) await piece(i).set(text.slice(i * PIECE, (i + 1) * PIECE));
        await dropPieces(count, before);
        await head.set(String(count));
      }),
    clear: () =>
      inOrder(async () => {
        await head.clear();
        await dropPieces(0, await kept());
      }),
  };
}

export const savedUserStore = createSavedUserStore();
