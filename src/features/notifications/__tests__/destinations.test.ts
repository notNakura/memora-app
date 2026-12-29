/**
 * @jest-environment node
 */
// Where each `notification.link` leads, over the real SQLite schema. Student 3 is in institutions 1 and 2.
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { addAssessment, seedSection } from '../../assessments/__fixtures__/assessments';
import { destinationOf, REFUSED, type View } from '../destinations';

jest.mock('expo-crypto', () => ({}));

type Node = Awaited<ReturnType<typeof openNodeDb>>;
let node: Node;
const to = (link: string | null, body = '', current: View | null = { institutionId: 1, role: 'student' }, userId = 3) =>
  destinationOf(node.db, { userId, notice: { link, body }, current });
const role = (institution: number, name: string) =>
  node.raw.exec(`INSERT INTO membership (user_id, institution_id, role, status) VALUES (3, ${institution}, '${name}', 'active')`);

beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
});

it('opens an assessment, its results and a deck in the institution they belong to', async () => {
  addAssessment(node.raw, 1);
  addAssessment(node.raw, 2, { section: 8, deck: 2 });
  addAssessment(node.raw, 3, { status: 'draft' });
  addAssessment(node.raw, 4, { opensAt: '2099-01-01T12:00:00', closesAt: '2099-01-02T12:00:00' }); // Announced before it opens.
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at) VALUES ('u-1', 2, 3, '2026-12-02T10:00:00', '2026-12-02T10:09:00')");
  const student = (institutionId: number) => ({ institutionId, role: 'student' });
  expect(await to('evaluacion/1')).toEqual({ href: '/student/assess', view: student(1), isTab: true });
  expect(await to('evaluacion/4')).toEqual({ href: '/student/assess', view: student(1), isTab: true });
  expect(await to('evaluacion/2')).toEqual({ href: '/student/assess', view: student(2), isTab: true });
  expect(await to('resultados/u-1')).toEqual({ href: '/attempt/u-1', view: student(2), isTab: false });
  expect(await to('mazo/2')).toEqual({ href: '/deck/2', view: student(2), isTab: false });
  role(2, 'teacher');
  expect(await to('mazo/2', '', { institutionId: 1, role: 'teacher' })).toMatchObject({ view: { institutionId: 2, role: 'teacher' } });

  // A draft, one that does not exist, and the results of somebody else.
  for (const link of ['evaluacion/3', 'evaluacion/99', 'evaluacion/x']) expect(await to(link)).toEqual({ refused: REFUSED.assessment });
  expect(await to('resultados/u-1', '', null, 4)).toEqual({ refused: REFUSED.results });
  node.raw.exec("UPDATE enrollment SET status = 'left', ended_at = '2026-12-05'; UPDATE membership SET status = 'removed'; UPDATE deck SET is_deleted = 1 WHERE deck_id = 1");
  expect(await to('evaluacion/1')).toEqual({ refused: REFUSED.assessment });
  expect(await to('mazo/1')).toEqual({ refused: REFUSED.deck });
  expect(await to('mazo/2')).toEqual({ refused: REFUSED.deck });
});

const at = (institutionId: number, asRole: string, href: string, isTab = true) => ({ href, view: { institutionId, role: asRole }, isTab });
/** Section 9, in institution 1 or 2, taught and attended by the person. */
const addSection = (institution: 1 | 2, subjectName: string, name: string) =>
  node.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO subject (subject_id, area_id, code, name) VALUES (9, ${institution === 1 ? 1 : 3}, 'X9', '${subjectName}');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (9, 9, 9, 3, '${name}', 'ABC239');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (9, 3, 'active')`);

describe('links with the id', () => {
  it('opens that section or institution, whatever the notice says', async () => {
    for (const institution of [1, 2]) for (const name of ['teacher', 'institution_admin']) role(institution, name);
    node.raw.exec('UPDATE section SET teacher_id = 3');
    expect(await to('solicitudes/seccion/8', 'Ana pidió unirse a Otro nombre · Z.')).toEqual(at(2, 'teacher', '/section/8/requests', false));
    expect(await to('usuarios/institucion/2', 'Ana pidió unirse a UNERG como estudiante.')).toEqual(at(2, 'institution_admin', '/admin/users'));
    expect(await to('moderacion/institucion/2')).toEqual(at(2, 'institution_admin', '/admin/moderation'));
    expect(await to('inicio/institucion/2', 'Ya estás en Otro nombre · Z.')).toEqual(at(2, 'student', '/student'));
  });

  it('explains when the person no longer has the role it needs there', async () => {
    role(1, 'teacher');
    role(1, 'institution_admin');
    node.raw.exec("UPDATE section SET teacher_id = 3 WHERE section_id = 7; UPDATE membership SET status = 'removed' WHERE institution_id = 2");
    expect(await to('solicitudes/seccion/8')).toEqual({ refused: REFUSED.requests });
    expect(await to('usuarios/institucion/2')).toEqual({ refused: REFUSED.admin });
    expect(await to('moderacion/institucion/2')).toEqual({ refused: REFUSED.admin });
    expect(await to('inicio/institucion/2')).toEqual({ refused: REFUSED.student });
  });

  it.each(['solicitudes/seccion/x', 'solicitudes/institucion/8', 'usuarios/institucion', 'moderacion/institucion/1/2', 'inicio/1'])(
    'does not guess when the link is malformed: %s',
    async (link) => {
      role(1, 'institution_admin');
      expect(await to(link, 'Ya estás en SI III · A.')).toEqual({ refused: REFUSED.unknown });
    },
  );
});

describe('older links, without the id', () => {
  const asks = (place: string) => `Ana Pérez pidió unirse a ${place}.`;

  it('opens the only section or institution with the whole name of the notice', async () => {
    role(2, 'teacher');
    role(2, 'institution_admin');
    role(1, 'institution_admin');
    node.raw.exec('UPDATE section SET teacher_id = 3');
    expect(await to('solicitudes', asks('Inglés 1 · B'))).toEqual(at(2, 'teacher', '/section/8/requests', false));
    expect(await to('usuarios', asks('Academia Llanos como profesor'))).toEqual(at(2, 'institution_admin', '/admin/users'));
    expect(await to('usuarios', asks('UNERG como estudiante'))).toEqual(at(1, 'institution_admin', '/admin/users'));
    expect(await to('inicio', 'Ya estás en Inglés 1 · B.')).toEqual(at(2, 'student', '/student'));
  });

  it('opens the institution that approved their request, with the role they asked for', async () => {
    const approved = (as: string, name = 'UNERG') => to('aprobada', `Tu solicitud para unirte a ${name} como ${as} fue aprobada.`, { institutionId: 2, role: 'student' });
    expect(await approved('estudiante')).toEqual(at(1, 'student', '/student'));
    expect(await approved('profesor')).toEqual({ refused: REFUSED.approved });
    for (const name of ['teacher', 'institution_admin']) role(1, name);
    node.raw.exec("INSERT INTO membership (user_id, institution_id, area_id, role, status) VALUES (3, 1, 1, 'area_admin', 'active')");
    expect(await approved('profesor')).toEqual(at(1, 'teacher', '/teacher'));
    expect(await approved('administrador de área')).toEqual(at(1, 'area_admin', '/area-admin'));
    expect(await approved('administrador de la institución')).toEqual(at(1, 'institution_admin', '/admin'));
    expect(await approved('estudiante', 'Otra')).toEqual({ refused: REFUSED.approved });
    node.raw.exec("UPDATE institution SET name = 'UNERG'");
    expect(await approved('estudiante')).toEqual({ refused: REFUSED.whichApproved });
  });

  it('explains when sections of two institutions have the same name', async () => {
    role(1, 'teacher');
    role(2, 'teacher');
    addSection(1, 'Inglés 1', 'B');
    node.raw.exec('UPDATE section SET teacher_id = 3');
    const current: View = { institutionId: 2, role: 'teacher' };
    expect(await to('solicitudes', asks('Inglés 1 · B'), current)).toEqual({ refused: REFUSED.whichSection });
    expect(await to('inicio', 'Ya estás en Inglés 1 · B.', { ...current, role: 'student' })).toEqual({ refused: REFUSED.whichInstitution('Hoy') });
    // The phone still has the other one, although the person does not teach it any more: the notice may be about it.
    node.raw.exec('UPDATE section SET teacher_id = 2 WHERE section_id = 8');
    expect(await to('solicitudes', asks('Inglés 1 · B'), current)).toEqual({ refused: REFUSED.whichSection });
  });

  it('does not take a section whose name is only the end of the one in the notice', async () => {
    role(1, 'teacher');
    role(2, 'teacher');
    addSection(1, 'Datos', 'A');
    node.raw.exec("UPDATE subject SET name = 'Bases de Datos' WHERE subject_id = 2; UPDATE section SET name = 'A', teacher_id = 3 WHERE section_id = 8");
    expect(await to('solicitudes', asks('Bases de Datos · A'))).toEqual(at(2, 'teacher', '/section/8/requests', false));
    expect(await to('inicio', 'Ya estás en Bases de Datos · A.')).toEqual(at(2, 'student', '/student'));
    node.raw.exec('UPDATE section SET teacher_id = 2 WHERE section_id = 8');
    expect(await to('solicitudes', asks('Bases de Datos · A'))).toEqual({ refused: REFUSED.requests });
    // Neither with a section the phone does not have any more.
    node.raw.exec('DELETE FROM enrollment WHERE section_id = 8; DELETE FROM section WHERE section_id = 8');
    expect(await to('solicitudes', asks('Bases de Datos · A'))).toEqual({ refused: REFUSED.requests });
    expect(await to('inicio', 'Ya estás en Bases de Datos · A.')).toEqual({ refused: REFUSED.section });
  });

  it('explains when the person administrates one institution and the notice is about another', async () => {
    expect(await to('usuarios', asks('UNERG como profesor'))).toEqual({ refused: REFUSED.admin });
    role(1, 'institution_admin');
    expect(await to('usuarios', asks('Academia Llanos como estudiante'))).toEqual({ refused: REFUSED.admin });
    node.raw.exec('DELETE FROM membership WHERE institution_id = 2; DELETE FROM institution WHERE institution_id = 2');
    expect(await to('usuarios', asks('Academia Llanos como estudiante'))).toEqual({ refused: REFUSED.admin });
  });

  it('explains when two institutions have the same name', async () => {
    role(1, 'institution_admin');
    role(2, 'institution_admin');
    node.raw.exec("UPDATE institution SET name = 'UNERG'");
    expect(await to('usuarios', asks('UNERG como estudiante'))).toEqual({ refused: REFUSED.whichInstitution('Usuarios') });
  });

  it('explains when the notice does not name the institution, even if the person administrates only one', async () => {
    role(1, 'institution_admin');
    expect(await to('usuarios', asks('Inglés 1 · B'))).toEqual({ refused: REFUSED.whichInstitution('Usuarios') });
    expect(await to('moderacion', 'Reportaron la tarjeta «a» del mazo «Verbos»: contenido inapropiado.')).toEqual({
      refused: REFUSED.whichInstitution('Moderación'),
    });
  });

  it('explains «Ya estás en…» of a section the person left', async () => {
    node.raw.exec("UPDATE enrollment SET status = 'left', ended_at = '2026-12-05' WHERE section_id = 8");
    expect(await to('inicio', 'Ya estás en Inglés 1 · B.')).toEqual({ refused: REFUSED.section });
  });
});

it('opens the tabs of the active institution, and explains what cannot be opened', async () => {
  expect(await to('repaso', '', { institutionId: 2, role: 'student' })).toEqual(at(2, 'student', '/student'));
  expect(await to('evaluar')).toEqual(at(1, 'student', '/student/assess'));
  expect(await to('evaluar', '', null)).toEqual({ refused: REFUSED.student });
  expect(await to('instituciones')).toEqual({ href: '/institutions', view: null, isTab: false });
  expect(await to(null)).toBeNull();
  expect(await to('algo-nuevo?x=1')).toEqual({ refused: REFUSED.unknown });
});

it('opens the reports of a card in the institution of its deck, and explains when it is gone', async () => {
  expect(await to('reportes?tarjeta=20')).toEqual(at(2, 'student', '/reports?card=20', false));
  role(2, 'teacher');
  expect(await to('reportes?tarjeta=20', '', { institutionId: 1, role: 'teacher' })).toEqual(at(2, 'teacher', '/reports?card=20', false));
  for (const link of ['reportes?tarjeta=99', 'reportes?tarjeta=x', 'reportes?tarjeta=20&otra=1', 'reportes']) {
    expect(await to(link)).toEqual({ refused: REFUSED.reports });
  }
  node.raw.exec("UPDATE membership SET status = 'removed' WHERE institution_id = 2; UPDATE deck SET is_deleted = 1 WHERE deck_id = 1");
  expect(await to('reportes?tarjeta=20')).toEqual({ refused: REFUSED.reports });
  expect(await to('reportes?tarjeta=10')).toEqual({ refused: REFUSED.reports });
});
