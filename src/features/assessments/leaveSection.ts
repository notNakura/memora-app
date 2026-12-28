// After leaving a section the server no longer accepts its attempts: they are sent before (Issue #45). It does accept the
// rest of one it already has, which is held while its institution is suspended.
import { ApiError } from '../../services/api/client';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { refusalOf } from '../../services/sync/refusedAttempts';
import { isSuspendedDeck, settleAttempts } from './attempts';

const IN_PROGRESS = 'Tienes una evaluación en curso en esta sección. Termínala en Evaluar antes de salir.';
const elsewhere = (title: string) =>
  `Tienes una evaluación en curso en otro teléfono: ${title}. Si sales, puede quedar sin terminar y sin nota. Termínala allí antes de salir.`;
const NOT_SENT = 'No pudimos enviar tu evaluación de esta sección, y si sales se perdería. Revisa tu conexión a internet e intenta de nuevo.';

// Only what the person can still end in Evaluar: not in an archived section, refused by the server or in a suspended
// institution.
const RUNNING = `SELECT a.title FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id JOIN section s ON s.section_id = a.section_id
  WHERE t.student_id = ? AND a.section_id = ? AND t.finished_at IS NULL AND t.started_here = ? AND NOT s.is_archived
    AND ${refusalOf('t.attempt_id')} IS NULL AND NOT ${isSuspendedDeck('a.deck_id')}`;
const UNSENT = `SELECT 1 FROM pending_change p JOIN attempt t ON p.record_id = t.attempt_id OR p.record_id LIKE t.attempt_id || ':%'
  JOIN assessment a ON a.assessment_id = t.assessment_id
  WHERE t.student_id = ? AND a.section_id = ? AND p.table_name IN ('attempt', 'answer') AND p.rejected_reason IS NULL
    AND NOT ${isSuspendedDeck('a.deck_id')}`;

const SYNC_WAIT_MS = 20_000;

/** With a slow server the person is not kept waiting: it goes on in the background, and what is on the phone decides. */
async function syncForAWhile() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([requestSync(), new Promise((resolve) => (timer = setTimeout(resolve, SYNC_WAIT_MS)))]);
  clearTimeout(timer);
}

/**
 * Sends what is pending of the section's assessments; throws, with a message for the person, when it cannot. An attempt in
 * progress on another phone (ATTEMPT_ELSEWHERE) does not keep them here: `anyway` leaves it as it is.
 */
export async function sendSectionAttempts(db: SyncDatabase, studentId: number, sectionId: number, anyway = false): Promise<void> {
  await settleAttempts(db, studentId, new Date());
  const running = (startedHere: 0 | 1) => db.getFirstAsync<{ title: string }>(RUNNING, [studentId, sectionId, startedHere]);
  const hasUnsent = async () => (await db.getFirstAsync(UNSENT, [studentId, sectionId])) !== null;
  if (await running(1)) throw new ApiError(0, 'ATTEMPT_IN_PROGRESS', IN_PROGRESS);
  // The download also brings what another phone started since the last one.
  if (!anyway || (await hasUnsent())) await syncForAWhile();
  if (await hasUnsent()) throw new ApiError(0, 'ATTEMPT_NOT_SENT', NOT_SENT);
  const other = anyway ? null : await running(0);
  if (other) throw new ApiError(0, 'ATTEMPT_ELSEWHERE', elsewhere(other.title));
}
