// Data of Mazos (17), read only from the local database so it works offline (docs/07_sincronizacion.md).
import type { SyncDatabase } from '../../services/sync/database';
import { type LockedUnit, readLockedUnits } from './lockedUnits';

export type DeckRole = 'student' | 'teacher';

export type DeckSummary = {
  deckId: number;
  name: string;
  /** Null in a personal deck, which has no subject and belongs to no institution. */
  subjectName: string | null;
  /** Null when the author chose not to show it. */
  authorName: string | null;
  isOwn: boolean;
  /** Active cards only. */
  cardCount: number;
  /** Days until the nearest exam (section or personal) from today on; 0 = today, null = no exam ahead. */
  daysToExam: number | null;
  /** Endorsed by the teacher of one of the person's sections. */
  isEndorsed: boolean;
  /** 0-100, or null while the person has not reviewed any of its cards. */
  mastery: number | null;
  /** Cards reviewed and not mastered yet: with an interval of days, and in their first steps. */
  inReview: number;
  learning: number;
  /** Locked units with cards of this deck, in order; always empty for a teacher. */
  lockedUnits: LockedUnit[];
};

export type DeckLists = { assigned: DeckSummary[]; mine: DeckSummary[] };

/** `institutionId` is null for who is in none: they only have their personal decks. */
type Scope = { userId: number; institutionId: number | null; role: DeckRole; today?: Date };

/** A deck of the local database, before it is told apart as assigned or own. */
export type DeckRow = {
  deck_id: number;
  name: string;
  subject_id: number | null;
  subject_name: string | null;
  author_name: string | null;
  is_own: number;
  visibility: 'private' | 'section' | 'institution';
  is_assigned: number;
  is_mine: number;
  is_endorsed: number;
  /** Nearest exam from today on, whoever set it, and nearest one set by a teacher. */
  exam_date: string | null;
  teacher_exam_date: string | null;
  total: number;
  reviewed: number;
  mastered: number;
  in_review: number;
};

// Archived sections are left out, as in the teacher panel of the API.
export const MY_SECTIONS: Record<DeckRole, string> = {
  student: `SELECT e.section_id FROM enrollment e JOIN section s ON s.section_id = e.section_id JOIN me ON e.student_id = me.user_id
            WHERE e.status = 'active' AND NOT s.is_archived`,
  teacher: 'SELECT s.section_id FROM section s JOIN me ON s.teacher_id = me.user_id WHERE NOT s.is_archived',
};

const decksSql = (role: DeckRole, where: string) => `
WITH me (user_id, institution_id, today) AS (VALUES (?, ?, ?)),
my_section AS (${MY_SECTIONS[role]}),
assigned AS (
  SELECT deck_id, exam_date FROM deck_assignment WHERE section_id IN (SELECT section_id FROM my_section)
),
added AS (SELECT ds.deck_id, ds.exam_date FROM deck_subscription ds JOIN me ON ds.student_id = me.user_id),
exam AS (
  SELECT x.deck_id, MIN(x.exam_date) AS exam_date
    FROM (SELECT * FROM assigned UNION ALL SELECT * FROM added) x JOIN me ON x.exam_date >= me.today
   GROUP BY x.deck_id
),
progress AS (
  SELECT c.deck_id, COUNT(*) AS total,
         SUM(CASE WHEN cs.status <> 'new' THEN 1 ELSE 0 END) AS reviewed,
         SUM(CASE WHEN cs.status = 'mastered' THEN 1 ELSE 0 END) AS mastered,
         SUM(CASE WHEN cs.status = 'review' THEN 1 ELSE 0 END) AS in_review
    FROM card c JOIN me LEFT JOIN card_state cs ON cs.card_id = c.card_id AND cs.student_id = me.user_id
   WHERE c.is_active
   GROUP BY c.deck_id
)
SELECT * FROM (
  SELECT d.deck_id, d.name, d.subject_id, subj.name AS subject_name, d.author_name, d.author_id = me.user_id AS is_own, d.visibility,
         d.deck_id IN (SELECT deck_id FROM assigned) AS is_assigned,
         (d.author_id = me.user_id OR (d.deck_id IN (SELECT deck_id FROM added)
           AND d.deck_id NOT IN (SELECT deck_id FROM assigned))) AS is_mine,
         EXISTS (SELECT 1 FROM deck_endorsement de WHERE de.deck_id = d.deck_id AND de.status = 'approved'
                    AND de.section_id IN (SELECT section_id FROM my_section)) AS is_endorsed,
         exam.exam_date,
         (SELECT MIN(s.exam_date) FROM assigned s WHERE s.deck_id = d.deck_id AND s.exam_date >= me.today) AS teacher_exam_date,
         COALESCE(p.total, 0) AS total, COALESCE(p.reviewed, 0) AS reviewed,
         COALESCE(p.mastered, 0) AS mastered, COALESCE(p.in_review, 0) AS in_review
    FROM deck d
    JOIN me
    LEFT JOIN subject subj ON subj.subject_id = d.subject_id
    LEFT JOIN area a ON a.area_id = subj.area_id
    LEFT JOIN exam ON exam.deck_id = d.deck_id
    LEFT JOIN progress p ON p.deck_id = d.deck_id
   WHERE NOT d.is_deleted AND NOT d.is_hidden
     AND (a.institution_id = me.institution_id OR (d.subject_id IS NULL AND d.author_id = me.user_id))
) WHERE ${where}`;

const pad = (n: number) => String(n).padStart(2, '0');
/** The phone's calendar day as YYYY-MM-DD: exam dates are days, without a time or a zone. */
export const localDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from)) / 86_400_000);

/**
 * Same definition as the teacher panel (memora-api, src/teacher/teacher.service.ts): share of the active cards
 * whose state is 'mastered', rounded; no data until one of them has been reviewed.
 */
const masteryOf = (row: DeckRow) =>
  row.total === 0 || row.reviewed === 0 ? null : Math.round((100 * row.mastered) / row.total);

/** Nearest exam first, decks without an exam last, then by name. */
const byExamThenName = (a: DeckSummary, b: DeckSummary) =>
  (a.daysToExam ?? Infinity) === (b.daysToExam ?? Infinity)
    ? a.name.localeCompare(b.name, 'es')
    : (a.daysToExam ?? Infinity) - (b.daysToExam ?? Infinity);

/**
 * Decks of the person in one institution: assigned to their sections, and created or added by them. The personal ones
 * are in every institution, and also without one.
 * `withLockedUnits: false` leaves lockedUnits empty: finding them builds the whole daily queue.
 */
export async function readDeckLists(
  db: SyncDatabase,
  { userId, institutionId, role, today = new Date(), withLockedUnits = true }: Scope & { withLockedUnits?: boolean },
): Promise<DeckLists> {
  const day = localDay(today);
  const rows = await db.getAllAsync<DeckRow>(decksSql(role, 'is_assigned OR is_mine'), [userId, institutionId, day]);
  const locked = role === 'student' && withLockedUnits ? await readLockedUnits(db, userId, today) : new Map<number, LockedUnit[]>();
  const pick = (belongs: (row: DeckRow) => number) =>
    rows
      .filter((row) => belongs(row))
      .map((row) => ({
        deckId: row.deck_id,
        name: row.name,
        subjectName: row.subject_name,
        authorName: row.author_name,
        isOwn: Boolean(row.is_own),
        cardCount: row.total,
        daysToExam: row.exam_date === null ? null : daysBetween(day, row.exam_date),
        isEndorsed: Boolean(row.is_endorsed),
        mastery: masteryOf(row),
        inReview: row.in_review,
        learning: row.reviewed - row.mastered - row.in_review,
        lockedUnits: locked.get(row.deck_id) ?? [],
      }))
      .sort(byExamThenName);
  return { assigned: pick((row) => row.is_assigned), mine: pick((row) => row.is_mine) };
}

/** Any deck of the institution that is on the phone, studied or not, or a personal one; null without one or when it is hidden or deleted. */
export const readDeckRow = (
  db: SyncDatabase,
  { userId, institutionId, role, today = new Date() }: Scope,
  deckId: number,
): Promise<DeckRow | null> =>
  db.getFirstAsync<DeckRow>(decksSql(role, 'deck_id = ?'), [userId, institutionId, localDay(today), deckId]);

/** Decks of the person that an administrator hid: the server still lists them to their author. */
export async function readHiddenDeckIds(db: SyncDatabase): Promise<Set<number>> {
  const rows = await db.getAllAsync<{ deck_id: number }>('SELECT deck_id FROM deck WHERE is_hidden', []);
  return new Set(rows.map((row) => row.deck_id));
}

/**
 * Whether this phone already has the data of the institution, or the person's own ones without it: 'waiting' until the first sync that includes it
 * ends (first sign-in, institution just joined), 'failed' when the last sync could not download it.
 */
export async function institutionDownload(
  db: SyncDatabase,
  { userId, institutionId }: Pick<Scope, 'userId' | 'institutionId'>,
  syncing: boolean,
): Promise<'ready' | 'waiting' | 'failed'> {
  const found =
    institutionId === null
      ? await db.getFirstAsync('SELECT 1 FROM app_user WHERE user_id = ?', [userId])
      : await db.getFirstAsync("SELECT 1 FROM membership WHERE user_id = ? AND institution_id = ? AND status = 'active' LIMIT 1", [
          userId,
          institutionId,
        ]);
  if (found) return 'ready';
  if (syncing) return 'waiting';
  const last = await db.getFirstAsync<{ cursor: string | null }>(
    'SELECT cursor FROM sync_log WHERE user_id = ? ORDER BY sync_id DESC LIMIT 1',
    [userId],
  );
  if (!last) return 'waiting';
  // A run that could not receive the server's data has no cursor.
  // Every download brings the person: without it, their data went when another account used this phone.
  return last.cursor === null || institutionId === null ? 'failed' : 'ready';
}
