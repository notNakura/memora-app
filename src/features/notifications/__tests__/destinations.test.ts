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

it('finds the section of a request by its id or by what the notice says', async () => {
  role(1, 'teacher');
  role(2, 'teacher');
  node.raw.exec('UPDATE section SET teacher_id = 3');
  const body = 'Ana Pérez pidió unirse a Inglés 1 · B.';
  const requests = { href: '/section/8/requests', view: { institutionId: 2, role: 'teacher' }, isTab: false };
  expect(await to('solicitudes', body)).toEqual(requests);
  expect(await to('solicitudes?seccion=8')).toEqual(requests);
  node.raw.exec("INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (9, 2, 3, 3, 'B', 'ABC236')");
  expect(await to('solicitudes', body)).toEqual({ href: '/teacher', view: { institutionId: 2, role: 'teacher' }, isTab: true });
  node.raw.exec('UPDATE section SET teacher_id = 2');
  expect(await to('solicitudes', body)).toEqual({ refused: REFUSED.requests });
});

it('opens the administration of the right institution, or says why not', async () => {
  const users = (institutionId: number) => ({ href: '/admin/users', view: { institutionId, role: 'institution_admin' }, isTab: true });
  expect(await to('usuarios')).toEqual({ refused: REFUSED.admin });
  role(2, 'institution_admin');
  expect(await to('usuarios')).toEqual(users(2));
  expect(await to('moderacion?institucion=1')).toEqual({ refused: REFUSED.admin });
  role(1, 'institution_admin');
  expect(await to('usuarios', 'Ana pidió unirse a UNERG como docente.')).toEqual(users(1));
  expect(await to('usuarios?institucion=2')).toEqual(users(2));
  expect(await to('moderacion')).toEqual({ refused: REFUSED.whichInstitution('Moderación') });
});

it('opens Inicio where the request was approved, and explains what cannot be opened', async () => {
  const home = (institutionId: number) => ({ href: '/student', view: { institutionId, role: 'student' }, isTab: true });
  expect(await to('inicio', 'Ya estás en Inglés 1 · B.')).toEqual(home(2));
  expect(await to('inicio', 'Ya estás en Otra · C.', null)).toEqual(home(1));
  expect(await to('repaso')).toEqual(home(1));
  expect(await to('evaluar')).toEqual({ ...home(1), href: '/student/assess' });
  expect(await to('instituciones')).toEqual({ href: '/institutions', view: null, isTab: false });
  expect(await to(null)).toBeNull();
  expect(await to('reportes?tarjeta=10')).toEqual({ refused: REFUSED.reports });
  expect(await to('algo-nuevo?x=1')).toEqual({ refused: REFUSED.unknown });
  node.raw.exec("UPDATE membership SET status = 'removed'");
  expect(await to('inicio')).toEqual({ refused: REFUSED.student });
});
