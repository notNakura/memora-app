// Reportar error (20) connected to the session and the local database.
import { useSQLiteContext } from 'expo-sqlite';
import { ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import { useSession } from '../auth/session';
import { stepsOf } from '../review/cardContent';
import type { SessionCard } from '../review/sessionData';
import { type Report, type ReportableCard, saveReport } from './reportCard';
import { ReportError } from './ReportError';

const SAVE_FAILED = 'No pudimos guardar tu reporte. Toca Enviar reporte otra vez.';

/** The card of a review, once answered: the report shows its answer. */
export function ReportReviewedCard({ card, onClose }: { card: SessionCard; onClose: () => void }) {
  const back = card.type === 'ordering' ? stepsOf(card.back).join(', ') : card.back;
  return <ReportCard card={{ ...card, back }} onClose={onClose} />;
}

/** Put it next to a card, with a key per card. */
export function ReportCard({ card, onClose }: { card: ReportableCard; onClose?: () => void }) {
  const db = useSQLiteContext();
  const { user } = useSession();
  if (!user) return null;
  const send = async (report: Report) => {
    try {
      await saveReport(db, user.id, card, report);
    } catch (err) {
      return err instanceof ReadOnlyInstitutionError ? err.message : SAVE_FAILED;
    }
    // Not awaited: without connection it is sent later.
    void requestSync();
    return null;
  };
  return <ReportError card={card} onSend={send} onClose={onClose} />;
}
