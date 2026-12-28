// Pure order of one review session: the daily queue, plus the cards that come back within minutes.
export type SessionQueue = {
  pending: number[];
  /** Answered cards still being learned, in the order they were answered. */
  repeats: { cardId: number; dueAt: Date }[];
  /** Cards that will not come back today. */
  done: number;
};

export const EMPTY_QUEUE: SessionQueue = { pending: [], repeats: [], done: 0 };

export const totalCards = ({ pending, repeats, done }: SessionQueue) => pending.length + repeats.length + done;

/** A repeat that is already due, else the next pending card, else the oldest repeat: the student never waits. */
export function nextCard({ pending, repeats }: SessionQueue, now: Date): number | null {
  const due = repeats.find((r) => r.dueAt <= now);
  return due?.cardId ?? pending[0] ?? repeats[0]?.cardId ?? null;
}

export function withoutCard(queue: SessionQueue, cardId: number): SessionQueue {
  return {
    ...queue,
    pending: queue.pending.filter((id) => id !== cardId),
    repeats: queue.repeats.filter((r) => r.cardId !== cardId),
  };
}

/** `repeatAt`: when the card is due again today, or null when it is done for the day. */
export function afterAnswer(queue: SessionQueue, cardId: number, repeatAt: Date | null): SessionQueue {
  const rest = withoutCard(queue, cardId);
  return repeatAt
    ? { ...rest, repeats: [...rest.repeats, { cardId, dueAt: repeatAt }] }
    : { ...rest, done: rest.done + 1 };
}
