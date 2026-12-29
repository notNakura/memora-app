/**
 * @jest-environment node
 */
// Mazos (17) against the real local schema (Node's SQLite).
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { readDeckLists, readDeckRow, readHiddenDeckIds, type DeckRole } from '../deckList';

const TODAY = new Date(2026, 9, 10, 23, 30);
const STUDENT = 3;
const TEACHER = 2;

type Raw = Awaited<ReturnType<typeof openNodeDb>>['raw'];

/** Institution 1: section 1 (student 3, teacher 2), section 2 (another teacher) and archived section 3 (both). */
async function open(extra = '') {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  run(
    raw,
    `INSERT INTO academic_term (term_id, institution_id, name, starts_on, ends_on) VALUES (1, 1, '2026-2', '2026-09-01', '2027-01-31');
     INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code, is_archived)
       VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA', 0), (2, 1, 1, 9, 'Sección 2', 'BBBBBB', 0), (3, 1, 1, 2, 'Sección 0', 'CCCCCC', 1);
     INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active'), (2, 3, 'pending'), (3, 3, 'active');
     ${extra}`,
  );
  const read = (role: DeckRole = 'student', institutionId = 1) =>
    readDeckLists(db, { userId: role === 'student' ? STUDENT : TEACHER, institutionId, role, today: TODAY });
  return { read, db };
}

const run = (raw: Raw, sql: string) => raw.exec(`PRAGMA foreign_keys = OFF; ${sql}; PRAGMA foreign_keys = ON;`);
const names = (decks: { name: string }[]) => decks.map((d) => d.name);
const deck = (id: number, name: string, author = 9, flags = '0, 0') =>
  `INSERT INTO deck (deck_id, author_id, subject_id, name, is_hidden, is_deleted) VALUES (${id}, ${author}, 1, '${name}', ${flags});`;
const assign = (id: number, section = 1, exam: string | null = null) =>
  `INSERT INTO deck_assignment (deck_id, section_id, exam_date) VALUES (${id}, ${section}, ${exam ? `'${exam}'` : 'NULL'});`;
const subscribe = (id: number, exam: string | null = null, student = STUDENT) =>
  `INSERT INTO deck_subscription (student_id, deck_id, exam_date) VALUES (${student}, ${id}, ${exam ? `'${exam}'` : 'NULL'});`;

describe('which decks appear', () => {
  it('Asignados: decks of the active, not archived sections of the person', async () => {
    const { read } = await open(
      deck(11, 'Activa') + assign(11) + deck(12, 'Inscripción pendiente') + assign(12, 2) + deck(13, 'Archivada') + assign(13, 3),
    );
    expect(names((await read('student')).assigned)).toEqual(['Activa']);
    expect(names((await read('teacher')).assigned)).toEqual(['Activa']);
  });

  it('Mis mazos: decks the person created or added, not those of other people', async () => {
    const { read } = await open(
      deck(11, 'Creado', STUDENT) + deck(12, 'Agregado') + subscribe(12) + deck(13, 'Agregado por otra persona') + subscribe(13, null, 8),
    );
    expect(names((await read('student')).mine)).toEqual(['Agregado', 'Creado']);
    // Deck 1 of the seed was created by the teacher.
    expect(names((await read('teacher')).mine)).toEqual(['Modelo ER']);
  });

  it('Mis mazos: the personal decks of the person, in any institution and without one; nobody else’s', async () => {
    const personal = (id: number, name: string, author: number) =>
      `INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (${id}, ${author}, NULL, '${name}');`;
    const { db, read } = await open(personal(11, 'Inglés', STUDENT) + personal(12, 'Ajeno', 8) + deck(13, 'De la materia', STUDENT));
    expect((await read()).mine.map((d) => [d.name, d.subjectName])).toEqual([['De la materia', 'SI III'], ['Inglés', null]]);
    const alone = await readDeckLists(db, { userId: STUDENT, institutionId: null, role: 'student' });
    expect([names(alone.assigned), names(alone.mine)]).toEqual([[], ['Inglés']]);
    expect(await readDeckRow(db, { userId: STUDENT, institutionId: null, role: 'student' }, 12)).toBeNull();
  });

  it('a personal exam date on an assigned deck does not repeat it in Mis mazos', async () => {
    const { read } = await open(deck(11, 'Asignado') + assign(11) + subscribe(11, '2026-10-15') + deck(12, 'Propio', STUDENT) + subscribe(12, '2026-10-16'));
    const { assigned, mine } = await read();
    expect([names(assigned), names(mine)]).toEqual([['Asignado'], ['Propio']]);
  });

  it('only the active institution, without deleted or hidden decks', async () => {
    const { read, db } = await open(
      subscribe(1) + subscribe(2) + deck(11, 'Oculto', STUDENT, '1, 0') + assign(11) + deck(12, 'Eliminado', STUDENT, '0, 1') + assign(12),
    );
    expect(names((await read('student', 1)).mine)).toEqual(['Modelo ER']);
    expect((await read('student', 1)).assigned).toEqual([]);
    expect(names((await read('student', 2)).mine)).toEqual(['Verbos']);
    expect([...(await readHiddenDeckIds(db))]).toEqual([11]);
  });
});

describe('what each deck shows', () => {
  it('subject and active cards only', async () => {
    const { read } = await open(
      subscribe(1) + `INSERT INTO card (card_id, deck_id, front, back, is_active) VALUES (11, 1, 'a', 'b', 1), (12, 1, 'a', 'b', 0);`,
    );
    expect((await read()).mine[0]).toMatchObject({ subjectName: 'SI III', cardCount: 2 });
  });

  it('author, and which decks are their own even when they hide their name', async () => {
    const { read } = await open(
      deck(11, 'Propio', STUDENT) + deck(12, 'Con autora') + assign(12) + deck(13, 'Autor oculto') + assign(13) +
        `UPDATE deck SET author_name = 'Carla Rojas' WHERE deck_id = 12;`,
    );
    const { mine, assigned } = await read();
    expect(mine[0]).toMatchObject({ isOwn: true, authorName: null });
    expect(assigned.map((d) => [d.name, d.isOwn, d.authorName])).toEqual([
      ['Autor oculto', false, null],
      ['Con autora', false, 'Carla Rojas'],
    ]);
  });

  it('locked units as in the daily queue, with the unit to master first', async () => {
    const card = (id: number, deckId: number, unit: number) =>
      `INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (${id}, ${deckId}, ${unit}, 'a', 'b');`;
    const { read, db } = await open(
      `INSERT INTO unit (unit_id, subject_id, number, name) VALUES (21, 1, 1, 'Uno'), (22, 1, 2, 'Dos'), (23, 1, 3, 'Tres'), (24, 1, 4, 'Cuatro');` +
        deck(11, 'Base') + assign(11) + card(101, 11, 21) +
        // Unit 2 has no cards in the decks of the student, only in one they do not study: it is skipped.
        deck(12, 'Avanzado') + assign(12) + card(102, 12, 23) + card(103, 12, 24) + deck(13, 'Ajeno') + card(104, 13, 22),
    );
    const locked = async (role?: DeckRole) =>
      (await read(role)).assigned.map((d) => [d.name, d.lockedUnits.map((u) => [u.number, u.previous])]);
    expect(await locked()).toEqual([['Avanzado', [[3, 1], [4, 3]]], ['Base', []]]);
    expect(await locked('teacher')).toEqual([['Avanzado', []], ['Base', []]]);

    await db.execAsync("INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (3, 101, 'mastered', 30, 5)");
    expect(await locked()).toEqual([['Avanzado', [[4, 3]]], ['Base', []]]);
    await db.execAsync("INSERT INTO unit_unlock (student_id, unit_id, granted_by, reason) VALUES (3, 24, 3, 'Reposo')");
    expect(await locked()).toEqual([['Avanzado', []], ['Base', []]]);
  });

  it('nearest exam that has not passed, from the teacher or personal', async () => {
    const { read } = await open(
      deck(11, 'Personal antes') + assign(11, 1, '2026-10-22') + subscribe(11, '2026-10-15') +
        deck(12, 'Personal pasado') + assign(12, 1, '2026-10-22') + subscribe(12, '2026-10-09') +
        deck(13, 'Hoy') + assign(13, 1, '2026-10-10') +
        deck(14, 'Todo pasado') + assign(14, 1, '2026-10-01') +
        deck(15, 'Otra sección') + assign(15, 1) + assign(15, 2, '2026-10-12'),
    );
    expect((await read()).assigned.map((d) => [d.name, d.daysToExam])).toEqual([
      ['Hoy', 0],
      ['Personal antes', 5],
      ['Personal pasado', 12],
      ['Otra sección', null],
      ['Todo pasado', null],
    ]);
  });

  it('endorsement only when approved in one of the person’s sections', async () => {
    const endorse = (id: number, section: number, status: string) =>
      `INSERT INTO deck_endorsement (deck_id, section_id, teacher_id, status, reviewed_at) VALUES (${id}, ${section}, 2, '${status}', '2026-10-01');`;
    const { read } = await open(
      deck(11, 'Avalado') + assign(11) + endorse(11, 1, 'approved') + deck(12, 'En espera') + assign(12) + endorse(12, 1, 'pending') +
        deck(13, 'De otra sección') + assign(13) + endorse(13, 2, 'approved'),
    );
    expect((await read()).assigned.filter((d) => d.isEndorsed).map((d) => d.name)).toEqual(['Avalado']);
  });

  it('mastery as the teacher panel counts it: mastered over active cards, no data before the first review', async () => {
    const card = (id: number, deckId: number, status: string | null, active = 1) =>
      `INSERT INTO card (card_id, deck_id, front, back, is_active) VALUES (${id}, ${deckId}, 'a', 'b', ${active});` +
      (status ? `INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (3, ${id}, '${status}', 5, 5);` : '');
    const { read } = await open(
      deck(11, 'A medias') + assign(11) + card(101, 11, 'mastered') + card(102, 11, 'review') + card(103, 11, null) + card(104, 11, 'mastered', 0) +
        // Another person's progress on the phone never counts.
        `INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (8, 103, 'mastered', 5, 5);` +
        deck(12, 'Repasado sin dominar') + assign(12) + card(201, 12, 'learning') +
        deck(13, 'Sin repasar') + assign(13) + card(301, 13, 'new') + card(302, 13, null) +
        deck(14, 'Vacío') + assign(14),
    );
    expect((await read()).assigned.map((d) => [d.name, d.mastery, d.inReview, d.learning])).toEqual([
      ['A medias', 33, 1, 0],
      ['Repasado sin dominar', 0, 0, 1],
      ['Sin repasar', null, 0, 0],
      ['Vacío', null, 0, 0],
    ]);
  });
});
