import { plural } from '../review/reviewTexts';
import type { Goal, ProgressData, UnitName } from './progressData';

export const unitLabel = ({ number, subjectCode }: UnitName) => `Unidad ${number} de ${subjectCode}`;

export const cardsText = (n: number) => plural(n, 'tarjeta', 'tarjetas');

const UNITS_NAMED = 3;
export function masteredUnitsText(units: UnitName[]): string {
  const named = units.slice(0, UNITS_NAMED).map(unitLabel).join(', ');
  const rest = units.length - UNITS_NAMED;
  return `${units.length === 1 ? 'Unidad dominada' : 'Unidades dominadas'} ahora: ${named}${rest > 0 ? ` y ${rest} más` : ''}.`;
}

export function goalTexts(goal: Goal): { title: string; count: string; detail: string } {
  const missing = goal.target - goal.current;
  const left = missing === 1 ? 'Te falta' : 'Te faltan';
  return goal.kind === 'unit'
    ? { title: `Dominar la ${unitLabel(goal.unit)}`, count: `${goal.current} / ${goal.target}`, detail: `${left} ${cardsText(missing)} por dominar.` }
    : { title: 'Repasar siete días seguidos', count: `${goal.current} / ${goal.target}`, detail: `${left} ${plural(missing, 'día', 'días')}.` };
}

/** Whose cards are being told; undefined while there are none to tell. */
export function scopeText({ institution, hasPersonal }: Pick<ProgressData, 'institution' | 'hasPersonal'>): string | undefined {
  // The cards of a suspended institution do not count.
  if (institution && !(institution.isSuspended && hasPersonal)) return `Tus tarjetas en ${institution.name}${hasPersonal ? ' y en tus mazos propios' : ''}`;
  return hasPersonal ? 'Las tarjetas de tus mazos propios' : undefined;
}

/** What to do when there is nothing to measure yet; null when there is. */
export function emptyTexts({ institution, isAlone, total, mastery }: ProgressData): { title: string; text: string; action: 'decks' | 'review' | null } | null {
  if (isAlone && total === 0) {
    return { title: 'Todavía no tienes tarjetas', text: 'Aquí verás cuánto dominas. Haz un mazo con tus propias tarjetas en Mazos.', action: 'decks' };
  }
  // The personal decks are still studied without the institution.
  if (!institution && total === 0) {
    return { title: 'Ya no estás en esta institución', text: 'Sus tarjetas ya no cuentan aquí. Tu racha y tus insignias se conservan.', action: null };
  }
  if (institution?.isSuspended && total === 0) {
    return { title: 'Institución suspendida', text: `Las tarjetas de ${institution.name} no se pueden repasar por ahora, así que no cuentan aquí.`, action: null };
  }
  if (institution && total === 0) {
    return {
      title: 'Todavía no tienes tarjetas',
      text: `Aquí verás cuánto dominas de ${institution.name}. Agrega un mazo desde Mazos, o espera a que tu profesor asigne uno a tu sección.`,
      action: 'decks',
    };
  }
  if (mastery === null) {
    return { title: 'Todavía no has repasado', text: `Tienes ${cardsText(total)} por empezar. Haz tu primer repaso y aquí verás cómo avanzas.`, action: 'review' };
  }
  return null;
}
