/**
 * @jest-environment node
 */
import { getDailyQueue } from '../../../services/review';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { readDeckLists } from '../../decks/deckList';
import { addAssessment, seedSection } from '../__fixtures__/assessments';
import { readAssessments } from '../assessmentList';
import { factsText, hourText, phaseText, rulesOf } from '../assessmentTexts';

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('expo-sqlite', () => ({}));

const now = new Date('2026-12-20T15:00:00.000Z');
let node: Awaited<ReturnType<typeof openNodeDb>>;
beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
});
const read = (institutionId = 1) => readAssessments(node.db, { userId: 3, institutionId, now });

it('tells apart what is pending, in progress, presented and closed, the most urgent first', async () => {
  addAssessment(node.raw, 1, { closesAt: '2026-12-10T12:00:00', status: 'closed' });
  addAssessment(node.raw, 2);
  addAssessment(node.raw, 3, { opensAt: '2026-12-22T12:00:00' });
  addAssessment(node.raw, 4, { closesAt: '2026-12-21T12:00:00' });
  addAssessment(node.raw, 5);
  addAssessment(node.raw, 6, { closesAt: '2026-12-20T14:00:00' });
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at) VALUES
    ('done', 5, 3, '2026-12-19T12:00:00', '2026-12-19T12:10:00'), ('going', 6, 3, '2026-12-20T13:59:00Z', NULL), ('other', 2, 4, '2026-12-19T12:00:00', NULL)`);
  const list = await read();
  expect(list.map((a) => [a.assessmentId, a.phase])).toEqual([
    [6, 'in_progress'], [4, 'open'], [2, 'open'], [3, 'upcoming'], [5, 'presented'], [1, 'closed'],
  ]);
  const closes = `cierra en 3 días, el 23 dic a las ${hourText(new Date('2026-12-23T22:00:00Z'))}`;
  expect(phaseText(list[2], now)).toBe(`Pendiente · ${closes}`);
  expect(phaseText(list[3], now)).toBe(`Pendiente · abre en 2 días, el 22 dic a las ${hourText(new Date('2026-12-22T12:00:00Z'))} · ${closes}`);
  expect(phaseText(list[4], now)).toBe(`Presentada el 19 dic · ${closes}`);
  expect(phaseText(list[5], now)).toBe('Sin presentar · cerró el 10 dic');
});

it('opens and closes at the exact moment', async () => {
  addAssessment(node.raw, 1, { opensAt: '2026-12-20T15:00:00', closesAt: '2026-12-20T15:00:01' });
  addAssessment(node.raw, 2, { closesAt: '2026-12-20T15:00:00' });
  expect((await read()).map((a) => a.phase)).toEqual(['open', 'closed']);
});

it('applies the exception and the time factor of the person, and not those of somebody else', async () => {
  addAssessment(node.raw, 1, { closesAt: '2026-12-19T22:00:00', status: 'closed', questionSec: 60 });
  addAssessment(node.raw, 2, { totalMin: null });
  node.raw.exec(`UPDATE app_user SET time_factor = 1.5 WHERE user_id = 3;
    INSERT INTO assessment_exception (assessment_id, student_id, granted_by, extra_time_sec, new_closes_at, reason) VALUES
      (1, 3, 2, 300, '2026-12-21T22:00:00', 'Reposo'), (2, 4, 2, 600, '2026-12-30T22:00:00', 'Otra persona')`);
  const [adjusted, plain] = await read();
  expect(adjusted).toMatchObject({ phase: 'open', isAdjusted: true, closesAt: new Date('2026-12-21T22:00:00Z') });
  // 20 min × 1.5 + 5 min; per question, 60 s × 1.5 and its share of the 5 minutes.
  expect(adjusted.limits).toEqual({ totalMs: 35 * 60_000, questionMs: 190_000 });
  expect(factsText(adjusted)).toBe('3 preguntas · 35 minutos · 3 min 10 s por pregunta · meta: 80\u00a0% de aciertos');
  expect(plain).toMatchObject({ isAdjusted: false, closesAt: new Date('2026-12-23T22:00:00Z') });
  expect(factsText(plain)).toBe('3 preguntas · sin límite de tiempo · meta: 80\u00a0% de aciertos');
});

it('only lists published assessments of the active sections of the institution', async () => {
  addAssessment(node.raw, 1, { status: 'draft' });
  addAssessment(node.raw, 2, { type: 'diagnostic' });
  addAssessment(node.raw, 3, { section: 9 });
  addAssessment(node.raw, 4, { section: 8, deck: 2 }, [20]);
  expect(await read(1)).toEqual([]);
  expect((await read(2)).map((a) => a.assessmentId)).toEqual([4]);
  node.raw.exec("UPDATE enrollment SET status = 'left', ended_at = '2026-12-19' WHERE section_id = 8");
  expect(await read(2)).toEqual([]);
});

it('counts the question of an inactive card, which stays out of the queue and of the deck', async () => {
  addAssessment(node.raw, 1);
  expect((await read())[0].questionCount).toBe(3);
  expect((await getDailyQueue(node.db, { studentId: 3, now })).cards.map((c) => c.cardId)).toEqual([10, 12]);
  const { assigned } = await readDeckLists(node.db, { userId: 3, institutionId: 1, role: 'student', today: now });
  expect(assigned.map((d) => d.cardCount)).toEqual([2]);
});

it('writes the hour with a. m. and p. m.', () => {
  expect([0, 9, 12, 18].map((h) => hourText(new Date(2026, 11, 20, h, 5)).replaceAll('\u00a0', ' '))).toEqual(['12:05 a. m.', '9:05 a. m.', '12:05 p. m.', '6:05 p. m.']);
});

it('tells the rules of each assessment as it was set up', async () => {
  addAssessment(node.raw, 1, { totalMin: null });
  const [assessment] = await read();
  const rules = (changes: Partial<typeof assessment>) => rulesOf({ ...assessment, ...changes }).map(({ title, text }) => `${title}. ${text}`);
  const second = 5 * 60_000;
  expect(rules({})[0]).toBe('Sin límite de tiempo. Responde con calma: no hay reloj.');
  expect(rules({})[2]).not.toContain('el tiempo sigue corriendo');
  expect(rules({ limits: { totalMs: second, questionMs: null } })[0]).toBe(
    'Tienes 5 minutos. El tiempo empieza a correr al tocar «Empezar ahora». Si se acaba, la evaluación termina y lo que falte cuenta como fallado.',
  );
  expect(rules({ limits: { totalMs: null, questionMs: 60_000 } })[0]).toBe(
    'Tienes 1 minuto por pregunta. El tiempo empieza a correr al tocar «Empezar ahora». Si se acaba el de una pregunta, cuenta como fallada y pasas a la siguiente.',
  );
  expect(rules({ limits: { totalMs: second, questionMs: null } })[2]).toContain('si cierras la aplicación o abres otra sin salir de la evaluación, el tiempo sigue corriendo');
  expect(rules({})[2]).toBe('Si sales, queda en pausa. Sigues después en este teléfono, desde la misma pregunta, y puedes terminarla aunque ya haya cerrado.');
  expect(rules({ closesAt: null })[2]).not.toContain('cerrado');
  expect(rules({ allowsRetake: false })[3]).toBe('Tienes un solo intento. La meta es 80\u00a0% de aciertos.');
  expect(rules({ allowsRetake: true, createsPlan: false, closesAt: null })[3]).toBe(
    'Puedes tener un segundo intento. La meta es 80\u00a0% de aciertos. Si no llegas, podrás presentarla una vez más.',
  );
  expect(rules({ isRetake: true })[3]).toBe('Es tu segundo y último intento. La meta es 80\u00a0% de aciertos. Para la nota vale tu mejor intento.');
});
