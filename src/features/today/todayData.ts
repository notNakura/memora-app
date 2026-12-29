// Data of Inicio del estudiante (6), read only from the local database so it works offline.
import { getDailyQueue, getStreak, type QueueCard, studiesSomeDeck } from '../../services/review';
import type { SyncDatabase } from '../../services/sync/database';
import { type DeckSummary, readDeckLists } from '../decks/deckList';
import { type DaySummary, loadDaySummary } from '../review/sessionData';

/** FSRS difficulty goes from 1 to 10: these started with Otra vez or Difícil, or were forgotten later. */
const DIFFICULT_FROM = 6;
const DECKS_SHOWN = 6;

/** Without the locked units, which are not read here. */
export type TodayDeck = Omit<DeckSummary, 'lockedUnits'>;

export type TodayData = {
  streakDays: number;
  /** The same cards the session goes through, from every institution of the person (RF-59). */
  review: {
    total: number;
    fresh: number;
    difficult: number;
    known: number;
    /** From the person's own average times; null until they have answered some card. */
    minutes: number | null;
  };
  /** What was done today and what comes tomorrow; only when there is nothing to review now. */
  summary: DaySummary | null;
  /** Nearest exam among the decks of every institution and the personal ones, which say their name. */
  exam: { subjectName: string; days: number } | null;
  /** Decks of the active institution, the ones Mazos (17) lists. */
  decks: TodayDeck[];
  /** No deck to study in any institution. Mazos leaves out the ones of archived sections, but they are still reviewed. */
  hasNoDecks: boolean;
  /** They are in some section that is not archived, in any institution. */
  inSection: boolean;
};

const isDifficult = ({ memory }: QueueCard) => memory.isLeech || (memory.difficulty ?? 0) >= DIFFICULT_FROM;

function estimatedMinutes(cards: QueueCard[], averageMs: number | null): number | null {
  if (averageMs === null || !cards.length) return null;
  const total = cards.reduce((sum, { memory }) => sum + (memory.avgResponseMs ?? averageMs), 0);
  return Math.max(1, Math.round(total / 60_000));
}

const IN_SECTION = `SELECT 1 FROM enrollment e JOIN section s ON s.section_id = e.section_id
  WHERE e.student_id = ? AND e.status = 'active' AND NOT s.is_archived LIMIT 1`;

/** `activeInstitutionId` is null for who is in none. */
type Input = { userId: number; institutionIds: number[]; activeInstitutionId: number | null; now: Date };

export async function loadToday(db: SyncDatabase, { userId, institutionIds, activeInstitutionId, now }: Input): Promise<TodayData> {
  // First of all: it waits for a pull that is being written, so the rest is read after it.
  const { cards, newCount } = await getDailyQueue(db, { studentId: userId, now });
  const average = await db.getFirstAsync<{ ms: number | null }>('SELECT AVG(avg_response_ms) AS ms FROM card_state WHERE student_id = ?', [userId]);
  const streak = await getStreak(db, userId, now);

  const byInstitution = new Map<number | null, TodayDeck[]>();
  for (const institutionId of new Set([activeInstitutionId, ...institutionIds])) {
    const { assigned, mine } = await readDeckLists(db, { userId, institutionId, role: 'student', today: now, withLockedUnits: false });
    byInstitution.set(institutionId, [...new Map([...assigned, ...mine].map((deck) => [deck.deckId, deck])).values()]);
  }
  const nearestExamFirst = (a: TodayDeck, b: TodayDeck) => (a.daysToExam ?? 1e6) - (b.daysToExam ?? 1e6);
  const all = [...byInstitution.values()].flat().sort(nearestExamFirst);

  const difficult = cards.filter((card) => card.memory.status !== 'new' && isDifficult(card)).length;
  return {
    streakDays: streak?.currentDays ?? 0,
    review: {
      total: cards.length,
      fresh: newCount,
      difficult,
      known: cards.length - newCount - difficult,
      minutes: estimatedMinutes(cards, average?.ms ?? null),
    },
    summary: cards.length ? null : await loadDaySummary(db, userId, now),
    exam: all[0] && all[0].daysToExam !== null ? { subjectName: all[0].subjectName ?? all[0].name, days: all[0].daysToExam } : null,
    decks: (byInstitution.get(activeInstitutionId) ?? []).sort(nearestExamFirst).slice(0, DECKS_SHOWN),
    hasNoDecks: all.length === 0 && !(await studiesSomeDeck(db, userId)),
    inSection: (await db.getFirstAsync(IN_SECTION, [userId])) !== null,
  };
}
