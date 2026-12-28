import { sameAnswer, shuffledSteps, splitGap, spokenFront } from '../cardContent';
import { intervalText, secondsText, timeText } from '../reviewTexts';
import { afterAnswer, EMPTY_QUEUE, nextCard, totalCards } from '../sessionQueue';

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

it('compares written answers without case, accents or punctuation, and steps in their order', () => {
  expect(sameAnswer('cloze', ' Relación ', 'relacion.')).toBe(true);
  expect(sameAnswer('basic', 'relaciones', 'relación')).toBe(false);
  expect(sameAnswer('ordering', '1fn\n2FN\n\n3FN', '1FN|2FN|3FN')).toBe(true);
  expect(sameAnswer('ordering', '2FN\n1FN\n3FN', '1FN|2FN|3FN')).toBe(false);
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
