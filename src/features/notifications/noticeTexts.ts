import { localDay } from '../../services/review/dates';
import { forSex, type GenderedText } from '../../services/genderedText';
import type { Sex } from '../../services/api/client';
import { hourText } from '../assessments/assessmentTexts';
import { shortDate } from '../teacher/texts';
import type { NoticeItem } from './notices';

const PROFESSOR: GenderedText = { female: 'profesora', male: 'profesor', neutral: 'docente' };
const ADMIN: GenderedText = { female: 'administradora', male: 'administrador', neutral: 'administración' };

/**
 * The server writes these in masculine. Each pattern takes the whole phrase around the word, so the name of an
 * institution or of a person is never changed.
 */
const OWN_ROLE: [RegExp, GenderedText][] = [
  [/^(Ya eres )profesor()$/, PROFESSOR],
  [/^(Nuevo rol de )administrador()$/, ADMIN],
  [/^(Tu ingreso como |Tu solicitud para ser )profesor( en )/, PROFESSOR],
  [/^(Tu solicitud para unirte a .+ como )profesor( fue (?:aprobada|rechazada)\.)$/, PROFESSOR],
];
/** Whoever asks to join: their sex is never told to others. */
const SOMEONE_ELSE = /^(.+ pidió unirse a .+ como )profesor(\.)$/;

/** Title and body for the sex the person registered; neutral when they did not say it (RF-56). */
export function noticeText({ type, title, body }: Pick<NoticeItem, 'type' | 'title' | 'body'>, sex: Sex | null) {
  const adapt = (text: string) => {
    if (type === 'join_request') return text.replace(SOMEONE_ELSE, `$1${PROFESSOR.neutral}$2`);
    if (type !== 'membership_update') return text;
    return OWN_ROLE.reduce((result, [pattern, word]) => result.replace(pattern, `$1${forSex(word, sex)}$2`), text);
  };
  return { title: adapt(title), body: adapt(body) };
}

/** "7:00 p. m." today, "24 dic" before. Never cut in two lines. */
export function noticeTime(at: Date, now: Date): string {
  const text = localDay(at) === localDay(now) ? hourText(at) : shortDate(localDay(at));
  return text.replaceAll(' ', '\u00a0');
}
