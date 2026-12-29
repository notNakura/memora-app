// What screens 24 and 28 read from the phone, because the server does not send it.
import { UNIT_MASTERY } from '../../services/review/queueOrder';
import type { StudentPerformance } from '../../services/api/teacher';
import type { SyncDatabase } from '../../services/sync/database';

export type ArchivedTerm = { name: string; isClosed: boolean };

/** The latest term with archived sections of the teacher in the institution. Closing a term archives them (CU-28). */
export async function readArchivedTerm(db: SyncDatabase, userId: number, institutionId: number): Promise<ArchivedTerm | null> {
  const row = await db.getFirstAsync<{ name: string; status: string }>(
    `SELECT t.name, t.status FROM section s JOIN academic_term t ON t.term_id = s.term_id
      WHERE s.teacher_id = ? AND s.is_archived AND t.institution_id = ? ORDER BY t.starts_on DESC, t.term_id DESC LIMIT 1`,
    [userId, institutionId],
  );
  return row && { name: row.name, isClosed: row.status === 'closed' };
}

/** Units with cards in the decks of the section: the others cannot be mastered, so they never hold back the next one. */
export async function readUnitsWithCards(db: SyncDatabase, sectionId: number): Promise<Set<number>> {
  const rows = await db.getAllAsync<{ unit_id: number }>(
    `SELECT DISTINCT c.unit_id FROM card c JOIN deck d ON d.deck_id = c.deck_id
      WHERE c.is_active AND NOT d.is_deleted AND c.unit_id IS NOT NULL AND c.deck_id IN (
        SELECT deck_id FROM deck_assignment WHERE section_id = ?1
        UNION SELECT deck_id FROM deck_endorsement WHERE section_id = ?1 AND status = 'approved')`,
    [sectionId],
  );
  return new Set(rows.map((r) => r.unit_id));
}

type Unit = StudentPerformance['units'][number];

/**
 * Units the student cannot start yet, with the rule of the daily queue (docs/05_logica_fsrs.md) over the cards of the
 * section. `withCards` is empty while the phone has not downloaded them: then every unit counts.
 */
export function lockedUnits(units: Unit[], withCards: ReadonlySet<number>): Unit[] {
  const studied = units.filter((u) => withCards.size === 0 || u.mastery !== null || withCards.has(u.unitId));
  return studied.filter((u, i) => i > 0 && !u.unlocked && (studied[i - 1].mastery ?? 0) < UNIT_MASTERY * 100);
}
