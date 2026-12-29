/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { summary, TEACHER_DATA } from '../__fixtures__/assessments';
import { type AssessmentForm, changesOf, checkForm, fitQuestions, formOf, inputOf, isDraftOf, newForm, readSections } from '../form';
import { adjustedText, datesText, fromServer } from '../texts';

const sections = [
  { sectionId: 1, name: 'SI3 · Sección 1', decks: [{ deckId: 1, name: 'Modelo ER', cardCount: 2 }] },
  { sectionId: 2, name: 'SI3 · Sección 2', decks: [] },
];
const form = (over: Partial<AssessmentForm> = {}): AssessmentForm => ({ ...newForm(sections, 1), questionCount: '2', ...over });

it('reads only the current sections of the teacher in the institution, with the decks they can assess on', async () => {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(TEACHER_DATA);
  expect(await readSections(db, 2, 1)).toEqual([
    { sectionId: 1, name: 'SI3 · Sección 1 · 2026-II', decks: [{ deckId: 1, name: 'Modelo ER', cardCount: 2 }, { deckId: 3, name: 'Normalización', cardCount: 1 }] },
    { sectionId: 2, name: 'SI3 · Sección 2 · 2026-II', decks: [] },
  ]);
});

it('starts with the section of the Panel and its only deck, or asks for them', () => {
  expect(newForm(sections, 1)).toMatchObject({ sectionId: 1, deckId: 1, title: 'Evaluación Modelo ER', questionCount: '2' });
  expect(newForm(sections, null)).toMatchObject({ sectionId: null, deckId: null, title: '', questionCount: '15' });
});

it('never asks for more questions than cards', () => {
  expect(fitQuestions(form({ questionCount: '15' }), sections)).toBe('2');
  expect(fitQuestions(form(), sections)).toBeNull();
});

it('says what is wrong before sending it', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  expect(checkForm(form(), sections, now)).toEqual({});
  expect(checkForm(form({ sectionId: 2 }), sections, now)).toEqual({ deckId: 'Elige un mazo asignado a esta sección.' });
  const wrong = form({ questionCount: '0', minMastery: '49', totalTimeMin: '601', timePerQuestionSec: '4', title: ' ' });
  expect(Object.keys(checkForm(wrong, sections, now)).sort()).toEqual(['minMastery', 'questionCount', 'timePerQuestionSec', 'title', 'totalTimeMin']);
  const dates = { opensAt: '2026-11-17T12:00:00.000Z', closesAt: '2026-11-17T12:00:00.000Z' };
  expect(checkForm(form(dates), sections, now)).toEqual({ closesAt: 'El cierre debe ser posterior a la apertura.' });
  // It is only asked for once the students have it.
  const past = form({ opensAt: '2026-11-13T12:00:00.000Z', closesAt: '2026-11-14T11:59:00.000Z' });
  expect(checkForm(past, null, now)).toEqual({});
  expect(checkForm(past, null, now, true)).toEqual({ closesAt: 'La fecha de cierre ya pasó: elige una posterior.' });
});

it('sends dates with their zone and only what changed', () => {
  const saved = formOf(summary({ closesAt: '2026-11-18T03:59:00', totalTimeMin: 15 }));
  expect(saved).toMatchObject({ closesAt: '2026-11-18T03:59:00.000Z', totalTimeMin: '15', timePerQuestionSec: '' });
  expect(changesOf(saved, { ...saved, title: ` ${saved.title} ` })).toBeNull();
  expect(changesOf(saved, { ...saved, totalTimeMin: '', showGrade: true })).toEqual({ totalTimeMin: null, showGrade: true });
});

it('recognizes the draft of a creation whose answer was lost', () => {
  const input = inputOf(form({ questionCount: '15', closesAt: '2026-11-18T03:59:00.000Z' }));
  const draft = summary({ closesAt: '2026-11-18T03:59:00' });
  expect(isDraftOf(draft, input)).toBe(true);
  expect(isDraftOf({ ...draft, status: 'published' }, input)).toBe(false);
  expect(isDraftOf({ ...draft, minMastery: 70 }, input)).toBe(false);
});

it('tells the dates of the server in the zone of the phone, and the adjusted number', () => {
  expect(fromServer('2026-11-18T03:59:00')).toBe('2026-11-18T03:59:00.000Z');
  expect(datesText(summary())).toBe('Abre al publicarla · falta la fecha de cierre');
  expect(datesText(summary({ phase: 'closed', closesAt: '2026-11-18T03:59:00' }))).toMatch(/^Cerró el 1[78] nov( 2026)?, \d+:\d\d$/);
  expect(adjustedText(12, 15)).toContain('quedó con 12');
  expect(adjustedText(15, 15)).toBeNull();
});
