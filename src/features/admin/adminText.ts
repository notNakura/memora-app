// Spanish texts of the admin screens (34, 36, 37) built from API data. Grammatical gender is not adapted
// here: the admin never sees a member's sex individually (RNF-12), so member rows use the generic form.
import type { MembershipRole } from '../../services/api/client';
import { parseUtc } from '../../services/review/dates';
import type { AdminEntry, AgeGroup, AreaEntry, AuditEntry, JoinMode, MemberStatus, SexGroup } from '../../services/api/admin';

export const JOIN_MODES: { value: JoinMode; title: string; description: string }[] = [
  { value: 'open', title: 'Abierto', description: 'Entra quien tenga el código. Los profesores siempre quedan por confirmar.' },
  { value: 'approval', title: 'Con aprobación', description: 'Cada solicitud se revisa en Usuarios.' },
  {
    value: 'roster',
    title: 'Solo inscritos',
    description: 'Entran directo los de la lista de inscritos y el resto queda por confirmar.',
  },
];

const JOIN_MODE_LINE: Record<JoinMode, string> = {
  open: 'Ingreso abierto',
  approval: 'Ingreso con aprobación',
  roster: 'Ingreso solo inscritos',
};

/** "Ingreso con aprobación · 3 por confirmar" (design 34). */
export const joinLine = (mode: JoinMode, pending: number) =>
  pending > 0 ? `${JOIN_MODE_LINE[mode]} · ${pending} por confirmar` : JOIN_MODE_LINE[mode];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "12 materias · sin administrador de área", "9 materias · administra Ana Torres", "Sin administrador de área". */
export function areaLine(area: AreaEntry): string {
  const admins = area.admins.length
    ? `administra ${area.admins.map((a) => a.name).join(', ')}`
    : 'sin administrador de área';
  if (area.subjectCount === 0) return capitalize(admins);
  return `${area.subjectCount} ${area.subjectCount === 1 ? 'materia' : 'materias'} · ${admins}`;
}

export const adminScope = (admin: AdminEntry) => (admin.areaName ? `el área ${admin.areaName}` : 'toda la institución');

/**
 * What taking the role away does today: the membership ends, so whoever has no other one is out of the institution.
 * `stays` is null when it could not be found out.
 */
export function removalText(admin: AdminEntry, stays: boolean | null): string {
  const lost = `Dejará de administrar ${adminScope(admin)}.`;
  const back = 'Podrás devolverle el rol con «Reincorporar», en Usuarios › Retirados.';
  if (stays) return `${lost} Seguirá en la institución con su otro rol. ${back}`;
  const out = 'saldrá de la institución y dejará de verla en su aplicación.';
  return `${lost} ${stays === false ? `Como no tiene otro rol, ${out}` : `Si no tiene otro rol, ${out}`} ${back}`;
}

export const ROLE_TITLES: Record<MembershipRole, string> = {
  student: 'Estudiante',
  teacher: 'Profesor',
  area_admin: 'Administrador de área',
  institution_admin: 'Administrador de la institución',
};

const STATUS_TEXT: Record<MemberStatus, string> = {
  active: 'activo',
  invited: 'en la lista de inscritos, aún sin cuenta activa',
  pending: 'por confirmar',
  rejected: 'solicitud rechazada',
  removed: 'retirado de la institución',
};

/** "Estudiante · activo", "Estudiante · retirado de la institución" (design 36). */
export const memberLine = (role: MembershipRole, status: MemberStatus, areaName?: string | null) =>
  `${ROLE_TITLES[role]}${areaName ? ` de ${areaName}` : ''} · ${STATUS_TEXT[status]}`;

/** Groups of the statistics (36), with the words of the personal data form. */
export const SEX_LABELS: Record<SexGroup, string> = { female: 'Femenino', male: 'Masculino', not_given: 'Sin indicar' };
export const AGE_LABELS: Record<AgeGroup, string> = {
  under_18: 'Menos de 18 años',
  '18_20': '18 a 20 años',
  '21_23': '21 a 23 años',
  '24_26': '24 a 26 años',
  '27_plus': '27 años o más',
  not_given: 'Sin indicar',
};
export const HIDDEN_GROUPS =
  'Para cuidar los datos de cada persona, no mostramos la cantidad de los grupos con menos de 5 estudiantes ni la del siguiente más pequeño.';

const ROLE_REQUEST: Record<MembershipRole, string> = {
  student: 'Se registró como estudiante',
  teacher: 'Se registró como profesor',
  area_admin: 'Pide administrar un área',
  institution_admin: 'Pide administrar la institución',
};
export const requestLine = (role: MembershipRole) => ROLE_REQUEST[role];

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "10:12 a. m." */
export function clock(date: Date): string {
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m}\u00a0${h < 12 ? 'a.\u00a0m.' : 'p.\u00a0m.'}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The server's times are UTC, with the zone or without it. "hoy, 10:12 a. m.", "ayer, 6:40 p. m.", "lunes, 9:05 a. m." (this week), "2 nov, 4:15 p. m." (design 37). */
export function whenText(iso: string, now: Date = new Date()): string {
  const date = parseUtc(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const day =
    days === 0
      ? 'hoy'
      : days === 1
        ? 'ayer'
        : days > 1 && days < 7
          ? WEEKDAYS[date.getDay()]
          : `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return `${day}, ${clock(date)}`;
}

/** "hace 1 hora", "hace 5 minutos", "hace 2 días" (design 36, "Última importación"). */
export function agoText(iso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - parseUtc(iso).getTime()) / 60_000));
  if (minutes < 1) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  const days = Math.floor(hours / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "inscritos_SI3_2026-II.csv: 30 usuarios creados, 2 filas con error." */
export function importSummary(r: { fileName: string | null; created: number; loaded: number; errors: number }): string {
  const parts = [plural(r.created, 'usuario creado', 'usuarios creados')];
  if (r.loaded > r.created) parts.push(plural(r.loaded - r.created, 'cuenta existente agregada', 'cuentas existentes agregadas'));
  if (r.errors > 0) parts.push(plural(r.errors, 'fila con error', 'filas con error'));
  const text = `${parts.join(', ')}.`;
  return r.fileName ? `${r.fileName}: ${text}` : capitalize(text);
}

type Values = Record<string, unknown> | null;
const field = (v: unknown, key: string) =>
  v && typeof v === 'object' && key in v ? String((v as Record<string, unknown>)[key] ?? '') : '';

/**
 * Every action of the institution's log (memora-api, `audit()`), by subject: what the admin can filter by (screen 37,
 * "Filtrar"). The ones of the Memora team (`institution_suspended`, `account_blocked`) are of no institution and never come.
 */
export const AUDIT_GROUPS: { title: string; actions: { value: string; label: string }[] }[] = [
  {
    title: 'Personas',
    actions: [
      { value: 'membership_approved', label: 'Solicitudes aprobadas' },
      { value: 'membership_rejected', label: 'Solicitudes rechazadas' },
      { value: 'teacher_approved', label: 'Profesores confirmados' },
      { value: 'teacher_rejected', label: 'Profesores rechazados' },
      { value: 'role_changed', label: 'Cambios de rol' },
      { value: 'membership_removed', label: 'Miembros retirados' },
      { value: 'membership_reinstated', label: 'Miembros reincorporados' },
      { value: 'roster_imported', label: 'Importaciones de inscritos' },
      { value: 'email_corrected', label: 'Correos corregidos' },
      { value: 'password_reset_requested', label: 'Contraseñas restablecidas' },
    ],
  },
  {
    title: 'Institución y áreas',
    actions: [
      { value: 'admin_assigned', label: 'Administradores nombrados' },
      { value: 'admin_removed', label: 'Roles de administrador quitados' },
      { value: 'join_settings_changed', label: 'Cambios del ingreso' },
      { value: 'join_code_regenerated', label: 'Códigos nuevos' },
      { value: 'area_created', label: 'Áreas creadas' },
      { value: 'area_renamed', label: 'Áreas con otro nombre' },
      { value: 'area_deleted', label: 'Áreas eliminadas' },
    ],
  },
  {
    title: 'Lapsos y materias',
    actions: [
      { value: 'term_created', label: 'Lapsos creados' },
      { value: 'term_updated', label: 'Lapsos editados' },
      { value: 'term_closed', label: 'Lapsos cerrados' },
      { value: 'term_reopened', label: 'Lapsos reabiertos' },
      { value: 'term_deleted', label: 'Lapsos eliminados' },
      { value: 'subject_created', label: 'Materias creadas' },
      { value: 'subject_updated', label: 'Materias editadas' },
      { value: 'subject_deleted', label: 'Materias eliminadas' },
      { value: 'unit_created', label: 'Unidades creadas' },
      { value: 'unit_updated', label: 'Unidades editadas' },
      { value: 'unit_deleted', label: 'Unidades eliminadas' },
    ],
  },
  {
    title: 'Secciones',
    actions: [
      { value: 'section_created', label: 'Secciones creadas' },
      { value: 'section_updated', label: 'Secciones editadas' },
      { value: 'section_archived', label: 'Secciones archivadas' },
      { value: 'section_restored', label: 'Secciones restauradas' },
      { value: 'section_join_updated', label: 'Cambios del ingreso a una sección' },
      { value: 'section_code_renewed', label: 'Códigos de sección nuevos, por administración' },
      { value: 'section_code_regenerated', label: 'Códigos de sección nuevos, por el profesor' },
      { value: 'enrollment_approved', label: 'Ingresos a secciones aprobados' },
      { value: 'enrollment_rejected', label: 'Ingresos a secciones rechazados' },
      { value: 'enrollment_left', label: 'Estudiantes que salieron de una sección' },
      { value: 'student_removed', label: 'Estudiantes retirados de una sección' },
      { value: 'unit_unlocked', label: 'Unidades desbloqueadas' },
    ],
  },
  {
    title: 'Mazos y tarjetas',
    actions: [
      { value: 'deck_hidden', label: 'Mazos ocultados' },
      { value: 'deck_restored', label: 'Mazos restaurados' },
      { value: 'deck_kept', label: 'Mazos mantenidos' },
      { value: 'card_hidden', label: 'Tarjetas ocultadas' },
      { value: 'card_restored', label: 'Tarjetas restauradas' },
      { value: 'card_report_dismissed', label: 'Tarjetas mantenidas' },
      { value: 'card_deleted', label: 'Tarjetas eliminadas' },
      { value: 'deck_deleted', label: 'Mazos eliminados' },
      { value: 'deck_visibility_changed', label: 'Cambios de quién ve un mazo' },
      { value: 'deck_endorsed', label: 'Mazos avalados' },
      { value: 'deck_endorsement_rejected', label: 'Avales rechazados' },
      { value: 'deck_assigned', label: 'Mazos asignados' },
      { value: 'deck_assignment_updated', label: 'Asignaciones cambiadas' },
      { value: 'deck_unassigned', label: 'Asignaciones quitadas' },
    ],
  },
  {
    title: 'Evaluaciones',
    actions: [
      { value: 'assessment_published', label: 'Evaluaciones publicadas' },
      { value: 'assessment_updated', label: 'Evaluaciones editadas' },
      { value: 'assessment_questions_changed', label: 'Preguntas cambiadas' },
      { value: 'assessment_closed', label: 'Evaluaciones cerradas' },
      { value: 'assessment_reopened', label: 'Evaluaciones reabiertas' },
      { value: 'exception_granted', label: 'Tiempo extra' },
      { value: 'attempt_voided', label: 'Intentos anulados' },
    ],
  },
];

/** "SI3 · Sección 1"; the log keeps the whole section. */
const sectionName = (v: Values) => [field(v, 'subjectCode'), field(v, 'name')].filter(Boolean).join(' · ');

/**
 * What the person did, after the name: "importó 30 usuarios", "ocultó el mazo Física I – fórmulas". Without its target (a
 * server from before, or what no longer exists) it says it in general: "de una sección".
 */
export function auditDescription(entry: AuditEntry): string {
  const n = entry.newValue as Values;
  const o = entry.oldValue as Values;
  const name = field(n, 'name');
  const t = entry.target;
  const section = t?.section ? `la sección ${t.section.subjectCode} · ${t.section.name}` : 'una sección';
  const inSection = t?.section ? ` en ${section}` : '';
  const ofSection = t?.section ? ` de ${section}` : '';
  const student = t?.person ?? 'un estudiante';
  const deck = t?.deck ? `del mazo ${t.deck}` : '';
  const ofArea = t?.area ? ` del área ${t.area}` : '';
  const ofSubject = t?.subject ? ` de la materia ${t.subject}` : '';
  const assessment = t?.assessment ? `la evaluación ${t.assessment}` : '';
  switch (entry.action) {
    case 'area_created':
      return `creó el área ${name}`;
    case 'area_renamed':
      return `cambió el nombre del área ${field(o, 'name')} a ${name}`;
    case 'area_deleted':
      return `eliminó el área ${field(o, 'name')}`;
    case 'admin_assigned':
      return field(n, 'areaName')
        ? `nombró a ${name} administrador del área ${field(n, 'areaName')}`
        : `nombró a ${name} administrador de la institución`;
    case 'admin_removed':
      return field(o, 'role') === 'institution_admin'
        ? `quitó el rol de administrador de la institución a ${name}`
        : `quitó el rol de administrador${ofArea} a ${name}`;
    case 'join_settings_changed':
      return 'cambió el ingreso a la institución';
    case 'join_code_regenerated':
      return 'generó un código nuevo de la institución';
    case 'membership_approved':
      return `aprobó la solicitud de ${name}`;
    case 'membership_rejected':
      return `rechazó la solicitud de ${name}`;
    case 'role_changed':
      return `cambió el rol de ${name} a ${ROLE_TITLES[field(n, 'role') as MembershipRole]?.toLowerCase() ?? field(n, 'role')}`;
    case 'membership_removed':
      return `retiró a ${name} de la institución`;
    case 'membership_reinstated':
      return `reincorporó a ${name}`;
    case 'email_corrected':
      return `corrigió ${t?.person ? `el correo de ${t.person}` : 'un correo'} de la lista de inscritos (${field(n, 'email')})`;
    case 'password_reset_requested':
      return `envió a ${name} un código para restablecer la contraseña`;
    case 'roster_imported':
      return `importó ${plural(Number(field(n, 'created') || 0), 'usuario', 'usuarios')}${inSection}`;
    case 'deck_hidden':
      return `ocultó el mazo ${name}`;
    case 'deck_restored':
      return `restauró el mazo ${name}`;
    case 'deck_kept':
      return `mantuvo el mazo ${name}`;
    case 'card_hidden':
      return `ocultó una tarjeta reportada ${deck}`.trim();
    case 'card_restored':
      return `restauró una tarjeta ${deck}`.trim();
    case 'card_report_dismissed':
      return `mantuvo una tarjeta reportada ${deck}`.trim();
    case 'card_deleted':
      return `eliminó una tarjeta ${deck || 'de un mazo'}`;
    case 'deck_deleted':
      return name ? `eliminó el mazo ${name}` : 'eliminó un mazo privado';
    case 'deck_visibility_changed':
      return `cambió quién ve el mazo ${name}`;
    case 'deck_endorsed':
      return `avaló el mazo ${name}${inSection}`;
    case 'deck_endorsement_rejected':
      return `no avaló el mazo ${name}${inSection}`;
    case 'deck_assigned':
      return `asignó el mazo ${name} a ${section}`;
    case 'deck_assignment_updated':
      return `cambió la fecha de examen del mazo ${name}${inSection}`;
    case 'deck_unassigned':
      return t?.deck ? `quitó el mazo ${t.deck} de ${section}` : `quitó un mazo asignado a ${section}`;
    case 'teacher_approved':
      return t?.person ? `confirmó a ${t.person} como profesor` : 'confirmó a un profesor';
    case 'teacher_rejected':
      return t?.person ? `rechazó a ${t.person} como profesor` : 'rechazó a un profesor por confirmar';
    case 'term_created':
      return `creó el lapso ${name}`;
    case 'term_updated':
      return `editó el lapso ${name}`;
    case 'term_closed':
      return `cerró el lapso ${name}`;
    case 'term_reopened':
      return `reabrió el lapso ${name}`;
    case 'term_deleted':
      return `eliminó el lapso ${field(o, 'name')}`;
    case 'subject_created':
      return `creó la materia ${name}${ofArea}`;
    case 'subject_updated':
      return `editó la materia ${name}${ofArea}`;
    case 'subject_deleted':
      return `eliminó la materia ${field(o, 'name')}${ofArea}`;
    case 'unit_created':
      return `creó la unidad ${name}${ofSubject}`;
    case 'unit_updated':
      return `editó la unidad ${name}${ofSubject}`;
    case 'unit_deleted':
      return `eliminó la unidad ${field(o, 'name')}${ofSubject}`;
    case 'section_created':
      return `creó la sección ${sectionName(n)}`;
    case 'section_updated':
      return `editó la sección ${sectionName(n)}`;
    case 'section_archived':
      return `archivó la sección ${sectionName(n)}`;
    case 'section_restored':
      return `restauró la sección ${sectionName(n)}`;
    case 'section_join_updated':
      return `cambió el ingreso a ${section}`;
    case 'section_code_renewed':
    case 'section_code_regenerated':
      return `generó un código nuevo de ${section}`;
    case 'enrollment_approved':
      return `aprobó el ingreso de ${student} a ${section}`;
    case 'enrollment_rejected':
      return `rechazó el ingreso de ${student} a ${section}`;
    case 'enrollment_left':
      return `salió de ${section}`;
    case 'student_removed':
      // Older entries do not keep the name.
      return `retiró a ${name || student} de ${section}`;
    case 'unit_unlocked':
      return `desbloqueó ${t?.unit ? `la unidad ${t.unit}${ofSubject}` : 'una unidad'} a ${student}`;
    case 'assessment_published':
      return `publicó la evaluación ${field(n, 'title')}${ofSection}`;
    case 'assessment_updated':
      return `editó ${assessment || 'una evaluación publicada'}${ofSection}`;
    case 'assessment_questions_changed':
      return `cambió las preguntas de ${assessment || 'una evaluación publicada'}${ofSection}`;
    case 'assessment_closed':
      return `cerró la evaluación ${field(n, 'title')}${ofSection}`;
    case 'assessment_reopened':
      return `reabrió la evaluación ${field(n, 'title')}${ofSection}`;
    case 'exception_granted':
      return `dio tiempo extra a ${student}${assessment && ` en ${assessment}`}${ofSection}`;
    case 'attempt_voided':
      return assessment
        ? `anuló un intento sin terminar de ${student} en ${assessment}${ofSection}`
        : 'anuló un intento de evaluación sin terminar';
    default:
      return 'hizo un cambio';
  }
}

/** Actions done for one student, always with a reason. */
const WITH_REASON = ['exception_granted', 'unit_unlocked'];

/** Second line of a log entry: the file of an import or the reason of the extra time, or nothing extra, then the time. */
export function auditDetail(entry: AuditEntry, now?: Date): string {
  const file = entry.action === 'roster_imported' ? field(entry.newValue, 'fileName') : '';
  const reason = WITH_REASON.includes(entry.action) ? field(entry.newValue, 'reason') : '';
  const extra = file || (reason && `Motivo: ${reason}`);
  const when = whenText(entry.occurredAt, now);
  return extra ? `${extra} · ${when}` : capitalize(when);
}
