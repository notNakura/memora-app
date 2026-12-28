// Pure content rules of a card in a review: the gap, the steps and the comparison of a written answer.
export type CardType = 'basic' | 'cloze' | 'image_occlusion' | 'ordering';

const GAP = /_{2,}/g;

/** Steps of an "ordenar" card, separated by | (docs/06_importacion_csv.md). */
export const stepsOf = (back: string): string[] => back.split('|').map((s) => s.trim()).filter(Boolean);

/** The sentence cut at its only gap; null when it has none or several, and the answer cannot be placed. */
export function splitGap(front: string): [before: string, after: string] | null {
  const parts = front.split(GAP);
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}

/** Screen readers read "____" as nothing or as four symbols. */
export const spokenFront = (front: string) => front.replace(GAP, 'espacio en blanco');

export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Shuffled steps, never in the right order (it would give the answer away). */
export function shuffledSteps(back: string, random?: () => number): string[] {
  const steps = stepsOf(back);
  const mixed = shuffled(steps, random);
  return mixed.every((step, i) => step === steps[i]) ? [...mixed.slice(1), ...mixed.slice(0, 1)] : mixed;
}

const normalize = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Same answer except for case, accents, punctuation and spaces. Only a hint: the student grades the card. */
export function sameAnswer(type: CardType, written: string, back: string): boolean {
  if (type !== 'ordering') return normalize(written) === normalize(back);
  const lines = written.split(/[\n|]/).map(normalize).filter(Boolean);
  const steps = stepsOf(back).map(normalize);
  return lines.length === steps.length && lines.every((line, i) => line === steps[i]);
}
