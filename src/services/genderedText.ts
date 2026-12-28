// Texts with grammatical gender keep their three variants (docs/05_logica_fsrs.md, "Género gramatical").
import type { Sex } from './api/client';

export type GenderedText = { female: string; male: string; neutral: string };

export const forSex = (text: GenderedText, sex: Sex | null): string =>
  sex === 'female' || sex === 'male' ? text[sex] : text.neutral;
