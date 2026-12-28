// Keeps the reminders scheduled on the phone like the ones that should be, touching only what changed.
import type { SyncDatabase } from '../../services/sync/database';
import { cancel, dismissShown, readPermission, schedule, scheduledIds } from './device';
import { momentOf, type Person, upcoming } from './upcoming';

/** `person`: null when nobody is to be reminded (signed out, turned off, not a student). */
type Request = { db: SyncDatabase; person: Person | null };

let latest: Request | null = null;
let running: Promise<void> | null = null;

/** One at a time, and always ending with the last thing asked: what an account left half done never outlives it. */
export function updateReminders(request: Request): Promise<void> {
  latest = request;
  return (running ??= run());
}

async function run() {
  for (;;) {
    const request = latest!;
    // Without reminders the application works the same.
    await apply(request).catch(() => undefined);
    if (latest === request) {
      running = null;
      return;
    }
  }
}

async function apply(request: Request) {
  const { db, person } = request;
  const permission = await readPermission();
  if (permission === 'unavailable') return;
  const before = await scheduledIds();
  /** Already as they should be. */
  const settled = new Set<string>();
  const cancelUntil = async (moment: number) => {
    for (const id of before) {
      if (settled.has(id) || momentOf(id) > moment) continue;
      settled.add(id);
      await cancel(id);
    }
  };
  if (person && permission === 'granted') {
    // Today goes first: when the person leaves, the phone may stop the application soon after.
    for await (const { at, reminder } of upcoming(db, person, new Date())) {
      if (latest !== request) return;
      if (reminder) {
        if (!before.includes(reminder.id)) await schedule(reminder);
        settled.add(reminder.id);
      }
      await cancelUntil(at.getTime());
    }
    if (latest !== request) return;
  }
  await cancelUntil(Infinity);
  if (!person) await dismissShown();
}
