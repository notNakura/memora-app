// How a Reto de dominio ended, and whether it earned "Primer reto superado" (docs/05_logica_fsrs.md, "Insignias").
import { runExclusive, type SyncDatabase } from '../../services/sync/database';

export type ChallengeResult = {
  confirmed: number;
  /** The ones that go back to review, in the order they were asked. */
  failed: { cardId: number; front: string; back: string }[];
  /** It is the first one passed, so it earns the badge. */
  earnsBadge: boolean;
};

/**
 * The challenges the person passed on this phone: finished with all their cards confirmed, in decks they can still see.
 * What the server refused does not count: then only it can say.
 */
const PASSED = `SELECT h.challenge_id AS id FROM challenge h
  JOIN challenge_card x ON x.challenge_id = h.challenge_id
  LEFT JOIN card c ON c.card_id = x.card_id
  LEFT JOIN deck d ON d.deck_id = c.deck_id AND d.is_deleted = 0 AND (d.is_hidden = 0 OR d.author_id = h.student_id)
  LEFT JOIN subject s ON s.subject_id = d.subject_id
  LEFT JOIN area a ON a.area_id = s.area_id
  LEFT JOIN institution i ON i.institution_id = a.institution_id
 WHERE h.student_id = ? AND h.finished_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM pending_change p WHERE p.rejected_reason IS NOT NULL AND p.table_name IN ('challenge', 'challenge_card')
                      AND substr(p.record_id, 1, length(h.challenge_id)) = h.challenge_id)
 GROUP BY h.challenge_id HAVING MIN(x.confirmed = 1 AND d.deck_id IS NOT NULL AND (d.subject_id IS NULL OR i.status IS 'active')) = 1`;

export const readPassedChallenges = async (db: SyncDatabase, studentId: number): Promise<string[]> =>
  (await db.getAllAsync<{ id: string }>(PASSED, [studentId])).map((row) => row.id);

/** Waits for a pull that is being written. */
export const readResult = (db: SyncDatabase, studentId: number, challengeId: string): Promise<ChallengeResult> =>
  runExclusive(db, async () => {
    const cards = await db.getAllAsync<{ cardId: number; confirmed: number; front: string; back: string }>(
      `SELECT x.card_id AS cardId, x.confirmed, c.front, c.back FROM challenge_card x JOIN card c ON c.card_id = x.card_id
        WHERE x.challenge_id = ? ORDER BY x.rowid`,
      [challengeId],
    );
    const passed = await readPassedChallenges(db, studentId);
    const received = await db.getFirstAsync(
      "SELECT 1 FROM user_badge JOIN badge USING (badge_id) WHERE student_id = ? AND code = 'FIRST_CHALLENGE'",
      [studentId],
    );
    return {
      confirmed: cards.filter((card) => card.confirmed === 1).length,
      failed: cards.filter((card) => card.confirmed !== 1).map(({ cardId, front, back }) => ({ cardId, front, back })),
      earnsBadge: received === null && passed.length === 1 && passed[0] === challengeId,
    };
  });
