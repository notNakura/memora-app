// Words of "¿Por qué veo esta tarjeta?" (screen 10, RF-52) from the data of the card.
import type { CardExplanation, RatingPreview } from '../../services/review';
import { intervalText, plural, secondsText } from './reviewTexts';

export const percent = (value: number) => Math.round(value * 100);

export function lastReviewText(elapsedDays: number | null): string {
  if (elapsedDays === null) return 'Todavía no';
  const minutes = Math.max(1, Math.round(elapsedDays * 1440));
  if (minutes < 60) return `Hace ${minutes} min`;
  if (elapsedDays < 1) return `Hace ${Math.min(23, Math.round(minutes / 60))} h`;
  return `Hace ${plural(Math.round(elapsedDays), 'día', 'días')}`;
}

/** "2026-12-28" -> "28/12/2026" */
const dateText = (day: string) => day.slice(0, 10).split('-').reverse().join('/');

function reasonText({ reason, retrievability, targetRetention, examDate }: CardExplanation): string {
  if (reason === 'plan') return 'La fallaste en una evaluación: es parte de tu plan de refuerzo.';
  if (reason === 'new') return 'Es una tarjeta nueva: entra hoy dentro de tu límite diario de tarjetas nuevas.';
  if (reason === 'learning') return 'Todavía la estás aprendiendo, por eso vuelve pronto hasta que la recuerdes.';
  const goal = reason === 'exam' && examDate ? `Tu examen es el ${dateText(examDate)}, así que tu meta en este mazo subió a ${percent(targetRetention)} %. ` : '';
  // The scheduled date is in whole days, so a card may arrive a little before it crosses the goal.
  const below = retrievability !== null && percent(retrievability) < percent(targetRetention);
  return `${goal}${
    below
      ? `Tu probabilidad de recordarla bajó de ${goal ? 'esa' : 'tu'} meta, por eso aparece hoy.`
      : `Hoy le toca repaso, justo cuando tu probabilidad de recordarla llega a ${goal ? 'esa' : 'tu'} meta.`
  }`;
}

/** `good`: what the "Bien" button of the session shows; `from`: when the card was answered. */
export function whyText(why: CardExplanation, good: RatingPreview, from: Date): string {
  const next =
    good.appliedRating === good.rating
      ? `Si marcas Bien, volverá ${intervalText(good, from)}.`
      : `Hoy tardaste más del doble de tu promedio: si marcas Bien, se tomará como Difícil y volverá ${intervalText(good, from)}.`;
  const last = why.lastCorrection
    ? ` La última vez marcaste Bien, pero tardaste ${secondsText(why.lastCorrection.responseTimeMs)}, más del doble de tu promedio, así que se tomó como Difícil.`
    : '';
  return `${reasonText(why)} ${next}${last}`;
}
