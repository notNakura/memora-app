/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { checkCard, checkDeck, type FormCard, readFormSubjects, splitErrors, toDeckInput } from '../deckForm';

const card = (over: Partial<FormCard> = {}): FormCard => ({ key: 'k1', type: 'basic', unitId: null, front: '¿Qué es 3FN?', back: 'Una forma normal', options: [], ...over });
const options = (...texts: string[]) => texts.map((text, i) => ({ text, isCorrect: i === 0 }));

describe('what is missing in a card, with the rules of the server', () => {
  it.each<[string, Partial<FormCard>, object]>([
    ['complete', {}, {}],
    ['empty', { front: '', back: '' }, { front: 'Escribe la pregunta.', back: 'Escribe la respuesta.' }],
    ['too long', { front: 'a'.repeat(2001) }, { front: 'Puede tener hasta 2000 caracteres.' }],
    ['no gap', { type: 'cloze', front: 'La clave es única.' }, { front: 'Marca el espacio que hay que completar.' }],
    ['with a gap', { type: 'cloze', front: 'La ____ es única.' }, {}],
    ['one step', { type: 'ordering', back: 'Primero' }, { back: 'Escribe al menos dos pasos.' }],
    ['two steps', { type: 'ordering', back: 'Primero | Segundo' }, {}],
    ['good options', { options: options('Una forma normal', 'Una tabla') }, {}],
    ['repeated option', { options: options('Una forma normal', 'una FORMA normal') }, { options: 'Hay opciones repetidas o iguales a la respuesta.' }],
    ['long option', { options: options('Una forma normal', 'a'.repeat(256)) }, { options: 'Con opciones incorrectas, la respuesta y cada opción pueden tener hasta 255 caracteres.' }],
  ])('%s', (_name, over, errors) => expect(checkCard(card(over))).toEqual(errors));
});

it('what is missing in the deck', () => {
  expect(checkDeck({ name: ' ', subjectId: null, visibility: 'private', cards: [] })).toEqual({
    name: 'Escribe el nombre del mazo.',
    subjectId: 'Elige una materia.',
    cards: 'Agrega al menos una tarjeta.',
  });
});

it('the request has no screen data, and each error of the server goes to its card', () => {
  const form = { name: ' Resumen ', subjectId: 1, visibility: 'section' as const, cards: [card(), card({ key: 'k2', unitId: 11 })] };
  expect(toDeckInput(form)).toEqual({
    subjectId: 1,
    name: 'Resumen',
    visibility: 'section',
    cards: [
      { type: 'basic', unitId: null, front: '¿Qué es 3FN?', back: 'Una forma normal', options: [] },
      { type: 'basic', unitId: 11, front: '¿Qué es 3FN?', back: 'Una forma normal', options: [] },
    ],
  });
  expect(splitErrors({ name: 'Largo.', 'cards.1.unitId': 'Tarjeta 2: la unidad no es de la materia del mazo.' }, form.cards)).toEqual({
    deck: { name: 'Largo.' },
    cards: { k2: 'La unidad no es de la materia del mazo.' },
  });
});

it('subjects: only those of the person’s active sections in the institution, for each role', async () => {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO subject (subject_id, area_id, code, name) VALUES (5, 1, 'BD1', 'Bases de Datos'), (6, 1, 'X', 'Archivada');
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (12, 1, 2, 'Formas normales'), (11, 1, 1, 'Dependencias');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code, is_archived) VALUES
      (1, 1, 1, 2, 'Sección 1', 'A', 0), (2, 1, 1, 2, 'Sección 2', 'B', 0), (3, 2, 1, 2, 'Otra institución', 'C', 0), (4, 5, 1, 3, 'Sección 9', 'D', 0), (5, 6, 1, 2, 'Vieja', 'E', 1);
    INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active'), (2, 3, 'active'), (3, 3, 'active'), (5, 3, 'active');`);
  const scope = { userId: 3, institutionId: 1 };
  expect(await readFormSubjects(db, { ...scope, role: 'student' })).toEqual([
    { subjectId: 1, name: 'SI III', sections: ['Sección 1', 'Sección 2'], units: [{ unitId: 11, number: 1, name: 'Dependencias' }, { unitId: 12, number: 2, name: 'Formas normales' }] },
  ]);
  expect((await readFormSubjects(db, { ...scope, role: 'teacher' })).map((s) => s.name)).toEqual(['Bases de Datos']);
});
