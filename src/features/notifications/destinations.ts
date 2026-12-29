// Screen each notice opens. `notification.link` is "pantalla", "pantalla/id" or "pantalla/seccion/id"
// (docs/08_navegacion.md, Avisos). It is resolved with what is on the phone, so it also works offline: a destination that
// is gone, or that is not certain, is explained instead of opened.
import type { Href } from 'expo-router';
import type { MembershipRole } from '../../services/api/client';
import type { SyncDatabase } from '../../services/sync/database';
import { readAssessments } from '../assessments/assessmentList';
import { approvedIn, type NoticeItem } from './notices';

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
  whichSection:
    'Hay más de una sección con el nombre de este aviso y no sabemos de cuál es. Búscala en el Panel; si está en otra institución, cámbiala antes en Mis instituciones, en tu perfil.',
  section: 'No encontramos la sección de este aviso entre las tuyas. Puede que ya no estés en ella o que le hayan cambiado el nombre.',
  student: 'Ya no eres estudiante en la institución de este aviso. Puedes unirte otra vez desde Mis instituciones, en tu perfil.',
  admin: 'No administras la institución de este aviso. Puede que hayas dejado de hacerlo o que le hayan cambiado el nombre.',
  approved: 'No encontramos la institución de este aviso entre las tuyas. Puede que ya no estés en ella o que le hayan cambiado el nombre.',
  whichApproved: 'Estás en más de una institución con el nombre de este aviso. Elígela en Mis instituciones, en tu perfil.',
  whichInstitution: (screen: string) =>
    `No sabemos de qué institución es este aviso. Elígela en Mis instituciones, en tu perfil, y entra en ${screen}.`,
  reports: 'La tarjeta de este aviso ya no está disponible: eliminaron su mazo, dejó de compartirse contigo o ya no perteneces a su institución.',
  unknown: 'Esta versión de la aplicación todavía no puede abrir este aviso.',
};

type Input = { userId: number; notice: Pick<NoticeItem, 'link' | 'body'>; current: View | null; /** A student without an institution. */ isAlone?: boolean };
type Section = { section_id: number; institution_id: number; place: string; teaches: number; attends: number };

const idOf = (value: string | undefined) => (value && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null);

/** What the notice is about: "Ana pidió unirse a Inglés 1 · B.", "Ya estás en Inglés 1 · B.". Null when it was cut. */
const namedIn = (body: string): string | null => /^(?:.+ pidió unirse a|Ya estás en) (.+)\.$/.exec(body)?.[1] ?? null;

/**
 * Sections on the phone of the institutions of the person, with what they are in each one now. Also those that are not
 * theirs any more: an older notice may be about them.
 */
const sectionsOf = (db: SyncDatabase, userId: number) =>
  db.getAllAsync<Section>(
    `SELECT s.section_id, ar.institution_id, su.name || ' · ' || s.name AS place,
            (NOT s.is_archived AND s.teacher_id = ?1 AND EXISTS (SELECT 1 FROM membership m
              WHERE m.user_id = ?1 AND m.institution_id = ar.institution_id AND m.role = 'teacher' AND m.status = 'active')) AS teaches,
            (NOT s.is_archived AND EXISTS (SELECT 1 FROM enrollment e
              WHERE e.section_id = s.section_id AND e.student_id = ?1 AND e.status = 'active')) AS attends
       FROM section s JOIN subject su ON su.subject_id = s.subject_id JOIN area ar ON ar.area_id = su.area_id
      WHERE ar.institution_id IN (SELECT institution_id FROM membership WHERE user_id = ?1)`,
    [userId],
  );

/** Institutions where the person has that role now, as the last sync left them. */
const institutionsOf = (db: SyncDatabase, userId: number, roles: MembershipRole[]) =>
  db.getAllAsync<{ institution_id: number; name: string; role: MembershipRole }>(
    `SELECT m.institution_id, i.name, m.role FROM membership m JOIN institution i ON i.institution_id = m.institution_id
      WHERE m.user_id = ? AND m.status = 'active' AND m.role IN (${roles.map(() => '?').join(', ')}) ORDER BY m.membership_id`,
    [userId, ...roles],
  );

async function requests(db: SyncDatabase, { userId, notice }: Input, sectionId: number | null): Promise<Destination> {
  const named = namedIn(notice.body);
  const found = (await sectionsOf(db, userId)).filter((s) => (sectionId === null ? s.place === named : s.section_id === sectionId));
  const section = found.find((s) => s.teaches);
  if (!section) return { refused: REFUSED.requests };
  if (found.length > 1) return { refused: REFUSED.whichSection };
  return { href: `/section/${section.section_id}/requests` as Href, view: { institutionId: section.institution_id, role: 'teacher' }, isTab: false };
}

async function administration(db: SyncDatabase, { userId, notice }: Input, tab: { href: Href; name: string }, institutionId: number | null): Promise<Destination> {
  const isAdmin = (i: { role: MembershipRole }) => i.role === 'institution_admin';
  const mine = await institutionsOf(db, userId, ['student', 'teacher', 'area_admin', 'institution_admin']);
  let wanted = institutionId;
  if (wanted === null && mine.some(isAdmin)) {
    // The name of a section does not tell the institution: the phone only has the sections of the person.
    const name = /^(.+) como (?:estudiante|profesor)$/.exec(namedIn(notice.body) ?? '')?.[1];
    const named = new Set(mine.filter((i) => i.name === name).map((i) => i.institution_id));
    if (name === undefined || named.size > 1) return { refused: REFUSED.whichInstitution(tab.name) };
    [wanted = null] = named;
  }
  const found = mine.find((i) => isAdmin(i) && i.institution_id === wanted);
  if (!found) return { refused: REFUSED.admin };
  return { href: tab.href, view: { institutionId: found.institution_id, role: 'institution_admin' }, isTab: true };
}

/** A tab of the student in that institution. */
async function studentTab(db: SyncDatabase, userId: number, href: string, institutionId: number | undefined): Promise<Destination> {
  const mine = await institutionsOf(db, userId, ['student']);
  if (institutionId === undefined || !mine.some((i) => i.institution_id === institutionId)) return { refused: REFUSED.student };
  return { href: href as Href, view: { institutionId, role: 'student' }, isTab: true };
}

/** Inicio of the institution where a request was approved. */
async function home(db: SyncDatabase, { userId, notice }: Input, institutionId: number | null): Promise<Destination> {
  if (institutionId !== null) return studentTab(db, userId, '/student', institutionId);
  const named = namedIn(notice.body);
  const found = (await sectionsOf(db, userId)).filter((s) => s.place === named);
  if (!found.some((s) => s.attends)) return { refused: REFUSED.section };
  const [only, ...others] = new Set(found.map((s) => s.institution_id));
  return others.length ? { refused: REFUSED.whichInstitution('Hoy') } : studentTab(db, userId, '/student', only);
}

const HOMES: Record<MembershipRole, string> = { student: '/student', teacher: '/teacher', area_admin: '/area-admin', institution_admin: '/admin' };

/** First screen of the institution that approved their request, with the role they asked for. */
async function approved(db: SyncDatabase, { userId, notice }: Input): Promise<Destination> {
  const asked = approvedIn(notice.body);
  if (!asked) return { refused: REFUSED.unknown };
  const [only, ...others] = (await institutionsOf(db, userId, [asked.role])).filter((i) => i.name === asked.institution);
  if (!only) return { refused: REFUSED.approved };
  if (others.length) return { refused: REFUSED.whichApproved };
  return { href: HOMES[asked.role] as Href, view: { institutionId: only.institution_id, role: asked.role }, isTab: true };
}

/** Where the person can open that deck: with the role they are using now, if it is one of theirs there. */
async function deckView(db: SyncDatabase, { userId, current }: Input, deckId: number | null): Promise<View | null> {
  const row = await db.getFirstAsync<{ institution_id: number }>(
    `SELECT ar.institution_id FROM deck d JOIN subject su ON su.subject_id = d.subject_id JOIN area ar ON ar.area_id = su.area_id
      WHERE d.deck_id = ? AND NOT d.is_deleted`,
    [deckId],
  );
  const roles = (await institutionsOf(db, userId, ['student', 'teacher'])).filter((i) => i.institution_id === row?.institution_id);
  const found = roles.find((i) => i.role === current?.role) ?? roles[0];
  return found ? { institutionId: found.institution_id, role: found.role } : null;
}

async function deck(db: SyncDatabase, input: Input, deckId: number | null): Promise<Destination> {
  const view = await deckView(db, input, deckId);
  return view ? { href: `/deck/${deckId}` as Href, view, isTab: false } : { refused: REFUSED.deck };
}

/** Reportes y tarjetas problemáticas (29) at that card. The list itself says when its reports are already closed. */
async function reports(db: SyncDatabase, input: Input, cardId: number | null): Promise<Destination> {
  const card = await db.getFirstAsync<{ deck_id: number }>('SELECT deck_id FROM card WHERE card_id = ?', [cardId]);
  const view = await deckView(db, input, card?.deck_id ?? null);
  return view ? { href: `/reports?card=${cardId}` as Href, view, isTab: false } : { refused: REFUSED.reports };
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

/** What the id of these links is: "solicitudes/seccion/8". Older notices do not have it. */
const ID_OF: Record<string, string> = { solicitudes: 'seccion', usuarios: 'institucion', moderacion: 'institucion', inicio: 'institucion' };

/** Null when the notice has nothing to open: it says everything itself. */
export async function destinationOf(db: SyncDatabase, input: Input): Promise<Destination | null> {
  const { userId, current, notice: { link } } = input;
  if (link === null) return null;
  const [path, query] = link.split('?');
  const [screen, ...rest] = path.split('/');
  const [id] = rest;
  const givenId = ID_OF[screen] === id && rest.length === 2 ? idOf(rest[1]) : null;
  if (ID_OF[screen] && rest.length > 0 && givenId === null) return { refused: REFUSED.unknown };
  switch (screen) {
    case 'inicio':
      return home(db, input, givenId);
    case 'aprobada':
      return approved(db, input);
    case 'repaso':
      if (input.isAlone) return { href: '/student' as Href, view: null, isTab: true };
      return studentTab(db, userId, '/student', current?.institutionId);
    case 'instituciones':
      return { href: '/institutions' as Href, view: null, isTab: false };
    case 'solicitudes':
      return requests(db, input, givenId);
    case 'usuarios':
      return administration(db, input, { href: '/admin/users' as Href, name: 'Usuarios' }, givenId);
    case 'moderacion':
      return administration(db, input, { href: '/admin/moderation' as Href, name: 'Moderación' }, givenId);
    case 'evaluar':
      return studentTab(db, userId, '/student/assess', current?.institutionId);
    case 'evaluacion': {
      const view = await assessmentView(db, userId, idOf(id));
      return view ? { href: '/student/assess' as Href, view, isTab: true } : { refused: REFUSED.assessment };
    }
    case 'resultados':
      return results(db, userId, id);
    case 'mazo':
      return deck(db, input, idOf(id));
    case 'reportes':
      return reports(db, input, idOf(/^tarjeta=(\d+)$/.exec(query ?? '')?.[1]));
    default:
      return { refused: REFUSED.unknown };
  }
}
