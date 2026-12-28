// What to remind and when (docs/05_logica_fsrs.md, "Mensajes y notificaciones"). A scheduled reminder cannot read the
// database when it arrives, so each day is asked now, with the same queue and the same plans the screens will show then.
import { getDailyQueue } from '../../services/review';
import type { SyncDatabase } from '../../services/sync/database';
import { readResults } from '../assessments/attemptResults';
import { sessionDay } from '../assessments/assessmentTexts';

/** Whose reminders: `institutionIds` are the ones where the person is a student; `time` is 'HH:MM' on the phone's clock. */
export type Person = { userId: number; institutionIds: number[]; time: string };
export type Reminder = {
  /** The same reminder always has the same one. It starts with the moment and the person (see momentOf and ownerOf). */
  id: string;
  at: Date;
  title: string;
  body: string;
  userId: number;
  path: string;
  /** Institution the path needs active; null when any of the person's will do. */
  institutionId: number | null;
};

/** After this many days without opening the application they stop. Far from the 64 an iPhone keeps. */
export const MAX_REMINDERS = 14;
/** How far to look when the next cards are not due soon. */
export const DAYS_AHEAD = 30;

export const TODAY_PATH = '/student';
const ASSESS_PATH = '/student/assess';

// They are read on a locked screen: no names, no grades and nothing of the cards.
const TEXTS = {
  review: { title: 'Tu repaso de hoy', body: 'Tienes tarjetas por repasar. Con unos minutos basta.' },
  plan: { title: 'Tu plan de refuerzo', body: 'Hoy te tocan algunas tarjetas del plan. Puedes ir a tu ritmo.' },
  both: { title: 'Tu repaso de hoy', body: 'Tienes tarjetas por repasar. Tu plan de refuerzo te espera en Evaluar.' },
};

type OpenPlan = { assessmentId: number; attemptId: string; institutionId: number };

async function openPlans(db: SyncDatabase, { userId, institutionIds }: Person, now: Date): Promise<OpenPlan[]> {
  const plans: OpenPlan[] = [];
  for (const institutionId of institutionIds) {
    for (const { assessmentId, attemptId, plan, isSuspended } of await readResults(db, { userId, institutionId, now })) {
      if (plan?.pending.length && !isSuspended) plans.push({ assessmentId, attemptId, institutionId });
    }
  }
  return plans;
}

/** Whether the plan has cards for that day; the ones of the next days wait. */
async function hasCardsAt(db: SyncDatabase, userId: number, { assessmentId, attemptId }: OpenPlan, at: Date): Promise<boolean> {
  const plan = (await readResults(db, { userId, assessmentId, now: at })).find((r) => r.attemptId === attemptId)?.plan;
  return Boolean(plan?.pending.length) && sessionDay(plan!) === plan!.day;
}

async function reminderAt(db: SyncDatabase, { userId }: Person, plans: OpenPlan[], at: Date): Promise<Reminder | null> {
  const due: OpenPlan[] = [];
  for (const plan of plans) if (await hasCardsAt(db, userId, plan, at)) due.push(plan);
  const hasReview = (await getDailyQueue(db, { studentId: userId, now: at })).cards.length > 0;
  if (!hasReview && !due.length) return null;
  const kind = !due.length ? 'review' : hasReview ? 'both' : 'plan';
  const [plan] = due;
  const path = kind !== 'plan' ? TODAY_PATH : due.length > 1 ? ASSESS_PATH : `/reinforcement/${plan.attemptId}`;
  const institutionId = kind === 'plan' ? plan.institutionId : null;
  return { id: `${at.getTime()}:${userId}:${kind}:${path}`, at, ...TEXTS[kind], userId, path, institutionId };
}

export const momentOf = (id: string) => Number(id.split(':')[0]);
export const ownerOf = (id: string) => Number(id.split(':')[1]);

/** Whether there is something to review right now. */
export async function hasSomethingDue(db: SyncDatabase, person: Person, now: Date): Promise<boolean> {
  return (await reminderAt(db, person, await openPlans(db, person, now), now)) !== null;
}

/** Each of the next days at the person's time, in order, with its reminder or null when nothing will be left to review. */
export async function* upcoming(db: SyncDatabase, person: Person, now: Date): AsyncGenerator<{ at: Date; reminder: Reminder | null }> {
  const plans = await openPlans(db, person, now);
  const [hour, minute] = person.time.split(':').map(Number);
  let found = 0;
  for (let day = 0; day < DAYS_AHEAD && found < MAX_REMINDERS; day++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour, minute);
    if (at <= now) continue;
    const reminder = await reminderAt(db, person, plans, at);
    if (reminder) found += 1;
    yield { at, reminder };
  }
}
