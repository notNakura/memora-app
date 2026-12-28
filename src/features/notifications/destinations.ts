// Screen each notice opens. `notification.link` is "pantalla", "pantalla/id" or "pantalla?dato=valor"
// (docs/08_navegacion.md, Avisos). It is resolved with what is on the phone, so it also works offline: a destination that
// is gone is explained instead of opened.
import type { Href } from 'expo-router';
import type { MembershipRole } from '../../services/api/client';
import type { SyncDatabase } from '../../services/sync/database';
import { readAssessments } from '../assessments/assessmentList';
import type { NoticeItem } from './notices';

export type View = { institutionId: number; role: MembershipRole };
export type Destination =
  /** `view`: institution and role the screen needs active. `isTab`: it is a tab, not a screen over this one. */
  | { href: Href; view: View | null; isTab: boolean }
  | { refused: string };

export const REFUSED = {
  assessment: 'Esta evaluación ya no está disponible, o ya no estás en su sección.',
  results: 'Estos resultados ya no están disponibles, o ya no estás en la sección de esa evaluación.',
  deck: 'Este mazo ya no está disponible: lo eliminaron, dejó de compartirse contigo o ya no perteneces a su institución.',
  requests: 'No encontramos la sección de esta solicitud entre las tuyas. Puede que le hayan cambiado el nombre o que ya no la tengas asignada.',
  student: 'Ya no estás en ninguna sección como estudiante. Puedes unirte otra vez desde Mis instituciones, en tu perfil.',
  admin: 'Ya no administras la institución de este aviso.',
  whichInstitution: (screen: string) =>
    `Administras varias instituciones y este aviso no dice de cuál es. Elígela en Mis instituciones, en tu perfil, y entra en ${screen}.`,
  reports: 'La pantalla de reportes y tarjetas problemáticas todavía no está en la aplicación. Mientras tanto, puedes corregir la tarjeta desde tu mazo.',
  unknown: 'Esta versión de la aplicación todavía no puede abrir este aviso.',
};

type Input = { userId: number; notice: Pick<NoticeItem, 'link' | 'body'>; current: View | null };
type Place = { section_id: number; institution_id: number; place: string };

const idOf = (value: string | undefined) => (value && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null);

const SECTIONS = {
  teacher: 's.teacher_id = m.user_id',
  student: "EXISTS (SELECT 1 FROM enrollment e WHERE e.section_id = s.section_id AND e.student_id = m.user_id AND e.status = 'active')",
};

/** Sections of the person: the one with that id or, without it, those the notice names ("… Bases de Datos · Sección 1."). */
async function sectionsOf(db: SyncDatabase, { userId, notice }: Input, role: keyof typeof SECTIONS, sectionId: number | null) {
  const rows = await db.getAllAsync<Place>(
    `SELECT s.section_id, ar.institution_id, su.name || ' · ' || s.name AS place
       FROM membership m JOIN area ar ON ar.institution_id = m.institution_id JOIN subject su ON su.area_id = ar.area_id
       JOIN section s ON s.subject_id = su.subject_id
      WHERE m.user_id = ? AND m.role = ? AND m.status = 'active' AND NOT s.is_archived AND ${SECTIONS[role]}`,
    [userId, role],
  );
  return rows.filter((row) => (sectionId === null ? notice.body.endsWith(` ${row.place}.`) : row.section_id === sectionId));
}

/** Institutions where the person has that role now, as the last sync left them. */
const institutionsOf = (db: SyncDatabase, userId: number, roles: MembershipRole[]) =>
  db.getAllAsync<{ institution_id: number; name: string; role: MembershipRole }>(
    `SELECT m.institution_id, i.name, m.role FROM membership m JOIN institution i ON i.institution_id = m.institution_id
      WHERE m.user_id = ? AND m.status = 'active' AND m.role IN (${roles.map(() => '?').join(', ')}) ORDER BY m.membership_id`,
    [userId, ...roles],
  );

async function requests(db: SyncDatabase, input: Input, sectionId: number | null): Promise<Destination> {
  const [section, another] = await sectionsOf(db, input, 'teacher', sectionId);
  if (!section) return { refused: REFUSED.requests };
  const view: View = { institutionId: section.institution_id, role: 'teacher' };
  // Two sections with the same name: the Panel tells which one has requests.
  return another ? { href: '/teacher' as Href, view, isTab: true } : { href: `/section/${section.section_id}/requests` as Href, view, isTab: false };
}

async function administration(db: SyncDatabase, input: Input, tab: { href: Href; name: string }, institutionId: number | null): Promise<Destination> {
  const mine = await institutionsOf(db, input.userId, ['institution_admin']);
  const named = mine.filter((i) => (institutionId === null ? input.notice.body.includes(` a ${i.name} como `) : i.institution_id === institutionId));
  const [found] = institutionId === null && mine.length === 1 ? mine : named;
  if (found) return { href: tab.href, view: { institutionId: found.institution_id, role: 'institution_admin' }, isTab: true };
  return { refused: institutionId === null && mine.length > 1 ? REFUSED.whichInstitution(tab.name) : REFUSED.admin };
}

/** A tab of the student: in the institution given or named by the notice and, when it says none, in the active one. */
async function studentTab(db: SyncDatabase, input: Input, href: string, institutionId: number | null): Promise<Destination> {
  const mine = (await institutionsOf(db, input.userId, ['student'])).map((i) => i.institution_id);
  const [section] = await sectionsOf(db, input, 'student', null);
  const wanted = institutionId ?? section?.institution_id ?? input.current?.institutionId;
  const found = mine.find((id) => id === wanted) ?? (institutionId === null ? mine[0] : undefined);
  if (found === undefined) return { refused: REFUSED.student };
  return { href: href as Href, view: { institutionId: found, role: 'student' }, isTab: true };
}

async function deck(db: SyncDatabase, { userId, current }: Input, deckId: number | null): Promise<Destination> {
  const row = await db.getFirstAsync<{ institution_id: number }>(
    `SELECT ar.institution_id FROM deck d JOIN subject su ON su.subject_id = d.subject_id JOIN area ar ON ar.area_id = su.area_id
      WHERE d.deck_id = ? AND NOT d.is_deleted`,
    [deckId],
  );
  const roles = (await institutionsOf(db, userId, ['student', 'teacher'])).filter((i) => i.institution_id === row?.institution_id);
  const found = roles.find((i) => i.role === current?.role) ?? roles[0];
  if (!found) return { refused: REFUSED.deck };
  return { href: `/deck/${deckId}` as Href, view: { institutionId: found.institution_id, role: found.role }, isTab: false };
}

/** Institution where the person sees that assessment in Evaluar (12), with the same rules as that screen. */
async function assessmentView(db: SyncDatabase, userId: number, assessmentId: number | null): Promise<View | null> {
  for (const { institution_id: institutionId } of await institutionsOf(db, userId, ['student'])) {
    const assessments = await readAssessments(db, { userId, institutionId, now: new Date() });
    if (assessments.some((a) => a.assessmentId === assessmentId)) return { institutionId, role: 'student' };
  }
  return null;
}

async function results(db: SyncDatabase, userId: number, attemptId: string | undefined): Promise<Destination> {
  const attempt = await db.getFirstAsync<{ assessment_id: number }>(
    'SELECT assessment_id FROM attempt WHERE attempt_id = ? AND student_id = ? AND finished_at IS NOT NULL',
    [attemptId ?? null, userId],
  );
  const view = attempt && (await assessmentView(db, userId, attempt.assessment_id));
  return view ? { href: `/attempt/${attemptId}` as Href, view, isTab: false } : { refused: REFUSED.results };
}

/** Null when the notice has nothing to open: it says everything itself. */
export async function destinationOf(db: SyncDatabase, input: Input): Promise<Destination | null> {
  const { userId, notice: { link } } = input;
  if (link === null) return null;
  const [path, query = ''] = link.split('?');
  const [screen, id] = path.split('/');
  const params: Record<string, string | undefined> = Object.fromEntries(query.split('&').map((part) => part.split('=')));
  const institutionId = idOf(params.institucion);
  switch (screen) {
    case 'inicio':
    case 'repaso':
      return studentTab(db, input, '/student', institutionId);
    case 'instituciones':
      return { href: '/institutions' as Href, view: null, isTab: false };
    case 'solicitudes':
      return requests(db, input, idOf(params.seccion));
    case 'usuarios':
      return administration(db, input, { href: '/admin/users' as Href, name: 'Usuarios' }, institutionId);
    case 'moderacion':
      return administration(db, input, { href: '/admin/moderation' as Href, name: 'Moderación' }, institutionId);
    case 'evaluar':
      return studentTab(db, input, '/student/assess', institutionId);
    case 'evaluacion': {
      const view = await assessmentView(db, userId, idOf(id));
      return view ? { href: '/student/assess' as Href, view, isTab: true } : { refused: REFUSED.assessment };
    }
    case 'resultados':
      return results(db, userId, id);
    case 'mazo':
      return deck(db, input, idOf(id));
    case 'reportes':
      return { refused: REFUSED.reports };
    default:
      return { refused: REFUSED.unknown };
  }
}
