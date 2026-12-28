// Texts and dates of the teacher's assessments.
import type { AssessmentSummary } from '../../services/api/teacherAssessments';
import { localDay } from '../decks/deckList';
import { plural, shortDate } from '../teacher/texts';

/** The server returns UTC without the zone. */
export const fromServer = (stored: string | null) => (stored === null ? null : new Date(`${stored}Z`).toISOString());

/** '14 nov, 8:00' in the phone's zone; with the year when it is not the current one. */
export function momentText(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date().getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${shortDate(localDay(date))}${year}, ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export const STATUS: Record<AssessmentSummary['phase'], string> = {
  draft: 'Borrador',
  scheduled: 'Publicada · aún no abre',
  open: 'Publicada · abierta',
  closed: 'Cerrada',
};

export function datesText({ phase, opensAt, closesAt }: Pick<AssessmentSummary, 'phase' | 'opensAt' | 'closesAt'>): string {
  const opens = fromServer(opensAt);
  const closes = fromServer(closesAt);
  if (phase === 'closed') return closes ? `Cerró el ${momentText(closes)}` : 'Cerrada';
  const opening = opens ? `${phase === 'open' ? 'Abrió' : 'Abre'} el ${momentText(opens)}` : 'Abre al publicarla';
  return `${opening} · ${closes ? `cierra el ${momentText(closes)}` : 'falta la fecha de cierre'}`;
}

/** CU-12 3a. */
export const adjustedText = (created: number, requested: number) =>
  created < requested
    ? `El mazo no tenía suficientes tarjetas para ${plural(requested, 'pregunta', 'preguntas')}: quedó con ${created}.`
    : null;
