// Data of Reportar error (20): the report is a local row the sync sends when there is a connection.
import type { ReportReason } from '../../services/api/reports';
import { recordChange } from '../../services/sync/recordChange';
import { type SyncDatabase, withForeignKeysOff } from '../../services/sync/database';
import { stepsOf } from '../review/cardContent';

export const REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'missing_answer', label: 'Falta una respuesta válida' },
  { reason: 'wrong_answer', label: 'La respuesta es incorrecta' },
  { reason: 'confusing', label: 'La pregunta es confusa' },
  { reason: 'inappropriate', label: 'Contenido inapropiado' },
];
/** The steps of an "ordenar" card come separated by |. */
export const answerText = (type: string, back: string) => (type === 'ordering' ? stepsOf(back).join(', ') : back);
/** As the column of the server. */
export const DESCRIPTION_MAX = 500;

export type ReportableCard = {
  cardId: number;
  front: string;
  back: string;
  /** Where the card is: "SI3 · Unidad 2" or the name of its deck. */
  topic: string;
  /** Of the deck, when the card may not be on the phone: it tells which queued changes go if the person leaves it. */
  institutionId?: number;
};
export type Report = { reason: ReportReason; description: string };

/**
 * The server recognises a report sent twice by its content and `reported_at`, so the date is written once, here. Foreign
 * keys are off because the card of a deck the person has not added is not on the phone.
 */
export const saveReport = (db: SyncDatabase, userId: number, card: ReportableCard, { reason, description }: Report) =>
  withForeignKeysOff(db, () =>
    recordChange(db, 'error_report', null, 'insert', {
      card_id: card.cardId,
      reporter_id: userId,
      reason,
      description: description.trim() || null,
      reported_at: new Date().toISOString(),
      institution_id: card.institutionId,
    }),
  );
