// Builds the daily review queue from the local database (docs/05_logica_fsrs.md, "Cola del día").
import { runExclusive, type SyncDatabase } from '../sync/database';
import { type CardStateRow, loadDesiredRetention, loadExamDates, toMemory } from './cardMemory';
import { localDay, startOfLocalDay } from './dates';
import { type CardMemory, intervalFor, NEW_CARD, retrievabilityAt, targetRetention } from './fsrs';
import { interleave, lockedUnits } from './queueOrder';

export type QueueCard = {
  cardId: number;
  deckId: number;
  /** For the interleaving: a personal deck has no subject and is one of its own, with a negative number. */
  subjectId: number;
  unitId: number | null;
  memory: CardMemory;
  /** Probability of recalling it now (0–1); null for a new card. */
  retrievability: number | null;
  /** The student's goal for this deck, already raised in exam mode. */
  targetRetention: number;
};
export type DailyQueue = {
  /** In the order to study them: reviews by risk, then new cards. */
  cards: QueueCard[];
  reviewCount: number;
  newCount: number;
  /** New cards already seen today, which count against app_user.daily_new_limit. */
  newSeenToday: number;
  lockedUnitIds: number[];
};

type StudyRow = Omit<CardStateRow, 'status'> & {
  status: CardStateRow['status'] | null;
  card_id: number;
  deck_id: number;
  subject_id: number | null;
  unit_id: number | null;
  unit_number: number | null;
};

/**
 * Decks `d` the student studies: own, added, or assigned to one of their sections, archived or not. A personal deck is only
 * for its author. Takes the id three times.
 */
const STUDIED = `d.is_deleted = 0
     AND (d.author_id = ? OR (d.is_hidden = 0 AND d.subject_id IS NOT NULL AND d.deck_id IN (
       SELECT deck_id FROM deck_subscription WHERE student_id = ?
       UNION
       SELECT da.deck_id FROM deck_assignment da
         JOIN enrollment e ON e.section_id = da.section_id AND e.student_id = ? AND e.status = 'active')))`;

/**
 * Active cards `c` of the decks the student studies in all their institutions (RF-59), with their state `cs`. Suspended
 * institutions are read-only, so their cards cannot be reviewed; the personal decks have none. Takes the id four times. Progreso counts these same cards.
 */
export const STUDY_CARDS_FROM = `
    FROM card c
    JOIN deck d ON d.deck_id = c.deck_id
    LEFT JOIN subject s ON s.subject_id = d.subject_id
    LEFT JOIN area a ON a.area_id = s.area_id
    LEFT JOIN institution i ON i.institution_id = a.institution_id
    LEFT JOIN unit u ON u.unit_id = c.unit_id
    LEFT JOIN card_state cs ON cs.card_id = c.card_id AND cs.student_id = ?
   WHERE c.is_active = 1 AND (d.subject_id IS NULL OR i.status = 'active') AND ${STUDIED}`;

const STUDY_CARDS = `
  SELECT c.card_id, c.deck_id, d.subject_id, c.unit_id, u.number AS unit_number, cs.status, cs.stability, cs.difficulty,
         cs.format, cs.last_review_at, cs.due_at, cs.lapses, cs.avg_response_ms, cs.is_leech
  ${STUDY_CARDS_FROM}
   ORDER BY u.number, c.card_id`;

const DAY_MS = 86_400_000;
/** FSRS adds up to two days to the interval so Good stays after Hard, and Easy after Good. */
const MAX_EXTRA_DAYS = 2;

/**
 * Due, or already below a goal that went up after scheduling it (exam mode, a new desired_retention). The second case
 * needs a promised interval longer than any that goal gives: otherwise the date the rating button showed stands.
 */
function needsReview(memory: CardMemory, retention: number, now: Date): boolean {
  const { dueAt, lastReviewAt, stability } = memory;
  if (!dueAt || dueAt <= now) return true;
  const retrievability = retrievabilityAt(memory, now);
  if (!lastReviewAt || stability === null || retrievability === null || retrievability >= retention) return false;
  const promisedDays = Math.round((dueAt.getTime() - lastReviewAt.getTime()) / DAY_MS);
  return promisedDays > intervalFor(stability, retention) + MAX_EXTRA_DAYS;
}

/** Whether the queue takes cards from some deck, even when none is left for today. */
export const studiesSomeDeck = async (db: SyncDatabase, studentId: number): Promise<boolean> =>
  (await db.getFirstAsync(`SELECT 1 FROM deck d WHERE ${STUDIED} LIMIT 1`, [studentId, studentId, studentId])) !== null;

type QueueInput = { studentId: number; now: Date };

/** Waits for a pull that is being written, so the queue never mixes old and new data. */
export const getDailyQueue = (db: SyncDatabase, input: QueueInput): Promise<DailyQueue> =>
  runExclusive(db, () => buildQueue(db, input));

async function buildQueue(db: SyncDatabase, { studentId, now }: QueueInput): Promise<DailyQueue> {
  const rows = await db.getAllAsync<StudyRow>(STUDY_CARDS, [studentId, studentId, studentId, studentId]);
  const unlocks = await db.getAllAsync<{ unit_id: number }>('SELECT unit_id FROM unit_unlock WHERE student_id = ?', [studentId]);
  const examDates = await loadExamDates(db, studentId, now);
  const desired = await loadDesiredRetention(db, studentId);
  const user = await db.getFirstAsync<{ daily_new_limit: number }>('SELECT daily_new_limit FROM app_user WHERE user_id = ?', [studentId]);
  // Only a card's first scheduling review has no retrievability.
  const seen = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(DISTINCT card_id) AS n FROM review_log
      WHERE student_id = ? AND source <> 'practice' AND retrievability IS NULL AND datetime(occurred_at) >= datetime(?)`,
    [studentId, startOfLocalDay(now).toISOString()],
  );
  const newSeenToday = seen?.n ?? 0;

  const subjectOf = (row: StudyRow) => row.subject_id ?? -row.deck_id;
  const locked = lockedUnits(
    rows.map((r) => ({ subjectId: subjectOf(r), unitId: r.unit_id, unitNumber: r.unit_number, mastered: r.status === 'mastered' })),
    new Set(unlocks.map((u) => u.unit_id)),
  );
  const today = localDay(now);
  const due: (QueueCard & { retrievability: number })[] = [];
  const fresh: QueueCard[] = [];
  for (const row of rows) {
    const memory = row.status ? toMemory(row as CardStateRow) : { ...NEW_CARD };
    // A locked unit only holds back its new cards: the ones already started keep coming when they are due.
    if (memory.status === 'new' && row.unit_id !== null && locked.has(row.unit_id)) continue;
    const retention = targetRetention(desired, examDates.get(row.deck_id) ?? null, today);
    const card = { cardId: row.card_id, deckId: row.deck_id, subjectId: subjectOf(row), unitId: row.unit_id, memory, targetRetention: retention };
    if (memory.status === 'new') fresh.push({ ...card, retrievability: null });
    else if (needsReview(memory, retention, now)) due.push({ ...card, retrievability: retrievabilityAt(memory, now) ?? 0 });
  }
  due.sort((a, b) => a.retrievability - b.retrievability || a.cardId - b.cardId);

  const reviews = interleave(due);
  // New cards have no risk to respect, so every subject gets its share of the daily limit.
  const limit = Math.max(0, (user?.daily_new_limit ?? 20) - newSeenToday);
  const added = interleave(fresh, { window: fresh.length, limit });
  return {
    cards: [...reviews, ...added],
    reviewCount: reviews.length,
    newCount: added.length,
    newSeenToday,
    lockedUnitIds: [...locked],
  };
}
