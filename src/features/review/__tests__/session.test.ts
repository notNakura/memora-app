import type { CardExplanation, RatingPreview } from '../../../services/review';
import { orderedSteps, placeStep, sameAnswer, sameOrder, shuffledSteps, splitGap, spokenFront, type StepPlaces } from '../cardContent';
import { intervalText, secondsText, timeText } from '../reviewTexts';
import { afterAnswer, EMPTY_QUEUE, nextCard, totalCards } from '../sessionQueue';
import { lastReviewText, whyText } from '../whyTexts';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 20, 15, minutes));

it('brings a failed card back when it is due, or at once when there is nothing else', () => {
  let queue = { ...EMPTY_QUEUE, pending: [1, 2, 3] };
  queue = afterAnswer(queue, 1, at(5));
  expect(nextCard(queue, at(1))).toBe(2);
  expect(nextCard(queue, at(5))).toBe(1);
  queue = afterAnswer(queue, 2, null);
  queue = afterAnswer(queue, 3, at(4));
  // Nothing is due yet: the one that has waited longest, not the one just failed.
  expect(nextCard(queue, at(2))).toBe(1);
  expect([queue.done, totalCards(queue)]).toEqual([1, 3]);
  queue = afterAnswer(afterAnswer(queue, 1, null), 3, null);
  expect([nextCard(queue, at(2)), queue.done, totalCards(queue)]).toEqual([null, 3, 3]);
});

it('compares written answers without case, accents or punctuation, and steps letter by letter', () => {
  expect(sameAnswer(' Relación ', 'relacion.')).toBe(true);
  expect(sameAnswer('relaciones', 'relación')).toBe(false);
  expect(sameOrder('1FN|2FN|3FN', '1FN | 2FN | 3FN')).toBe(true);
  expect(sameOrder('2FN|1FN|3FN', '1FN | 2FN | 3FN')).toBe(false);
  expect(sameOrder('x - 1|x + 1', 'x + 1 | x - 1')).toBe(false);
});

it('numbers the steps in the order they are tapped, and swaps two without losing the rest', () => {
  const steps = ['c', 'a', 'b'];
  const tap = (places: StepPlaces, ...taps: number[]) => taps.reduce(placeStep, places);
  const wrong = tap([null, null, null], 1, 0);
  expect(orderedSteps(steps, wrong)).toBeNull();
  const full = tap(wrong, 2);
  expect(orderedSteps(steps, full)).toBe('a|c|b');
  // Taking out "c" and "b" leaves their places empty, and the next taps fill them from the first one.
  expect(tap(full, 0, 2)).toEqual([1, null, null]);
  expect(orderedSteps(steps, tap(full, 0, 2, 2, 0))).toBe('a|b|c');
});

it('places the gap and never shows the steps in the right order', () => {
  expect(splitGap('Una clave ____ identifica cada fila.')).toEqual(['Una clave ', ' identifica cada fila.']);
  expect(splitGap('____ y ____')).toBeNull();
  expect(spokenFront('Una clave ____')).toBe('Una clave espacio en blanco');
  for (const random of [() => 0, () => 0.5, () => 0.999]) {
    const steps = shuffledSteps('1FN|2FN|3FN', random);
    expect(steps).not.toEqual(['1FN', '2FN', '3FN']);
    expect([...steps].sort()).toEqual(['1FN', '2FN', '3FN']);
  }
});

it('writes intervals and times in Spanish', () => {
  expect(intervalText({ intervalDays: 0, dueAt: at(10) }, at(0))).toBe('en 10 min');
  expect(intervalText({ intervalDays: 1, dueAt: at(0) }, at(0))).toBe('en 1 día');
  expect(intervalText({ intervalDays: 4, dueAt: at(0) }, at(0))).toBe('en 4 días');
  expect([secondsText(200), secondsText(9_400), secondsText(80_000), secondsText(120_000)]).toEqual(['1 s', '9 s', '1 min 20 s', '2 min']);
  expect(timeText(9000, null)).toBe('Respondiste en 9 s');
});

describe('why the card is in the queue', () => {
  const good: RatingPreview = { rating: 3, appliedRating: 3, dueAt: at(0), intervalDays: 15 };
  const text = (why: Partial<CardExplanation>, preview = good) =>
    whyText(
      { reason: 'at_risk', lastReviewAt: at(0), elapsedDays: 6, retrievability: 0.88, targetRetention: 0.9, examDate: null, ifCorrect: good, lastCorrection: null, ...why },
      preview,
      at(0),
    );

  it('gives the reason of each case', () => {
    expect(text({})).toBe('Tu probabilidad de recordarla bajó de tu meta, por eso aparece hoy. Si marcas Bien, volverá en 15 días.');
    // Never says it went below the goal when the percentages on screen say otherwise.
    expect(text({ retrievability: 0.91 })).toMatch(/^Hoy le toca repaso, justo cuando .* llega a tu meta\./);
    expect(text({ reason: 'new', retrievability: null, elapsedDays: null })).toMatch(/^Es una tarjeta nueva: .*límite diario/);
    expect(text({ reason: 'learning', retrievability: 1 })).toMatch(/^Todavía la estás aprendiendo/);
    // An exam that did not raise the goal is not the reason.
    expect(text({ examDate: '2027-02-28' })).not.toMatch(/examen/);
    expect(text({ reason: 'exam', targetRetention: 0.95, examDate: '2026-12-28' })).toBe(
      'Tu examen es el 28/12/2026, así que tu meta en este mazo subió a 95 %. Tu probabilidad de recordarla bajó de esa meta, por eso aparece hoy. Si marcas Bien, volverá en 15 días.',
    );
  });

  it('tells the time correction of the last review and of this one', () => {
    expect(text({ lastCorrection: { rating: 3, appliedRating: 2, responseTimeMs: 13_000 } })).toMatch(
      /La última vez marcaste Bien, pero tardaste 13 s, más del doble de tu promedio, así que se tomó como Difícil\.$/,
    );
    expect(text({}, { ...good, appliedRating: 2, intervalDays: 9 })).toMatch(/si marcas Bien, se tomará como Difícil y volverá en 9 días\.$/);
  });

  it('says how long ago the last review was', () => {
    expect([null, 0, 0.02, 0.5, 0.99, 1.2, 5.9].map(lastReviewText)).toEqual([
      'Todavía no', 'Hace 1 min', 'Hace 29 min', 'Hace 12 h', 'Hace 23 h', 'Hace 1 día', 'Hace 6 días',
    ]);
  });
});
