import { dayNumber, localDay } from '../../services/review/dates';
import { plural, secondsText } from '../review/reviewTexts';
import { shortDate } from '../teacher/texts';
import type { Rejection } from '../../services/sync/refusedAttempts';
import type { AssessmentSummary } from './assessmentList';
import type { ReinforcementPlan, TimeOut } from './attemptResults';

/** "6:05 p. m.", which stays on one line. */
export function hourText(at: Date): string {
  const hour = at.getHours() % 12 || 12;
  return `${hour}:${String(at.getMinutes()).padStart(2, '0')}\u00a0${at.getHours() < 12 ? 'a.' : 'p.'}\u00a0m.`;
}

/** "hoy a las 6:00 p. m.", "mañana a las 8:00 a. m.", "en 3 días, el 23 dic a las 6:00 p. m." or, once past, "el 12 dic". */
export function momentText(at: Date, now: Date): string {
  const days = dayNumber(localDay(at)) - dayNumber(localDay(now));
  if (days < 0) return `el ${shortDate(localDay(at))}`;
  const day = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días, el ${shortDate(localDay(at))}`;
  return `${day} a las ${hourText(at)}`;
}

const closingText = ({ closesAt }: { closesAt: Date | null }, now: Date) =>
  closesAt === null ? 'sin fecha de cierre' : `${closesAt <= now ? 'cerró' : 'cierra'} ${momentText(closesAt, now)}`;

/** "Presentada el 19 dic · cierra mañana a las 6:00 p. m." */
export const presentedText = ({ finishedAt, closesAt }: { finishedAt: Date; closesAt: Date | null }, now: Date) =>
  `Presentada ${momentText(finishedAt, now)} · ${closingText({ closesAt }, now)}`;

/** "66,67" */
export const decimalText = (value: number) => String(value).replace('.', ',');
export const percentText = (value: number) => `${decimalText(value)}\u00a0%`;

/** "Te faltan 13,33 puntos para la meta." */
export function goalText({ masteryPct, minMastery }: { masteryPct: number; minMastery: number }): string {
  const missing = Math.round((minMastery - masteryPct) * 100) / 100;
  if (missing <= 0) return 'Alcanzaste la meta de esta evaluación.';
  return `Te ${missing === 1 ? 'falta 1 punto' : `faltan ${decimalText(missing)} puntos`} para la meta.`;
}

/** "Pendiente · cierra mañana a las 6:00 p. m." */
export function phaseText(assessment: AssessmentSummary, now: Date): string {
  const closing = closingText(assessment, now);
  switch (assessment.phase) {
    case 'open':
      return `${assessment.isRetake ? 'Segunda oportunidad' : 'Pendiente'} · ${closing}`;
    case 'upcoming':
      return `Pendiente · abre ${momentText(assessment.opensAt!, now)} · ${closing}`;
    case 'in_progress':
      return `${assessment.isPaused ? 'En pausa' : 'En curso'} · ${closing}`;
    case 'presented':
      return presentedText({ finishedAt: assessment.finishedAt!, closesAt: assessment.closesAt }, now);
    case 'closed':
      return `Sin presentar · ${closing}`;
  }
}

export const durationText = (ms: number) =>
  ms >= 60_000 && ms % 60_000 === 0 ? plural(ms / 60_000, 'minuto', 'minutos') : secondsText(ms);

/** "10 preguntas · 20 minutos · 1 minuto por pregunta · dominio mínimo 80 %" */
export function factsText({ questionCount, limits: { totalMs, questionMs }, minMastery }: AssessmentSummary): string {
  return [
    plural(questionCount, 'pregunta', 'preguntas'),
    ...(totalMs === null ? [] : [durationText(totalMs)]),
    ...(questionMs === null ? [] : [`${durationText(questionMs)} por pregunta`]),
    ...(totalMs === null && questionMs === null ? ['sin límite de tiempo'] : []),
    `dominio mínimo ${minMastery}\u00a0%`,
  ].join(' · ');
}

export type Rule = { title: string; text: string };

/** What the person should know before the clock starts (docs/05_logica_fsrs.md, Evaluaciones). */
export function rulesOf({ limits: { totalMs, questionMs }, minMastery, closesAt, isRetake, allowsRetake, createsPlan }: AssessmentSummary): Rule[] {
  const isTimed = totalMs !== null || questionMs !== null;
  const each = questionMs === null ? null : `${durationText(questionMs)} por pregunta`;
  const time = [
    'El tiempo empieza a correr al tocar «Empezar ahora».',
    ...(each ? ['Si se acaba el de una pregunta, cuenta la opción que tengas marcada y pasas a la siguiente. Sin ninguna, cuenta como fallada.'] : []),
    ...(totalMs === null ? [] : [`Si se acaba${each ? ' el total' : ''}, la evaluación termina: cuenta la opción que tengas marcada y lo que falte cuenta como fallado.`]),
  ];
  const goal = `La meta es ${minMastery}\u00a0% de aciertos.`;
  const again = [...(createsPlan ? ['al completar tu plan de refuerzo'] : []), ...(closesAt ? ['antes del cierre'] : [])].join(' y ');
  return [
    isTimed
      ? { title: totalMs === null ? `Tienes ${each}` : `Tienes ${durationText(totalMs)}${each ? ` en total y ${each}` : ''}`, text: time.join(' ') }
      : { title: 'Sin límite de tiempo', text: 'Responde con calma: no hay reloj.' },
    { title: 'No se vuelve atrás', text: 'Eliges una opción para avanzar y ya no puedes cambiarla.' },
    {
      title: 'Si sales, queda en pausa',
      text: `Sigues después en este teléfono, desde la misma pregunta.${isTimed ? ' Pero si cierras la aplicación o abres otra sin salir de la evaluación, el tiempo sigue corriendo.' : ''}`,
    },
    isRetake
      ? { title: 'Es tu segundo y último intento', text: `${goal} Para la nota vale tu mejor intento.` }
      : allowsRetake
        ? { title: 'Puedes tener un segundo intento', text: `${goal} Si no llegas, podrás presentarla una vez más${again ? `, ${again}` : ''}.` }
        : { title: 'Tienes un solo intento', text: goal },
  ];
}

export const ADJUSTED = 'La fecha o el tiempo están ajustados para ti.';

export const CLOCK_RUNNING = 'El tiempo sigue corriendo.';
export const ELSEWHERE =
  'La empezaste en otro teléfono: termínala allí. Si lo perdiste o reinstalaste la aplicación, pide a tu profesor que anule este intento para presentarla otra vez.';
export const ELSEWHERE_CLOSED = 'Ya cerró: pide también otra fecha de cierre.';
export const PAUSED = 'El tiempo está detenido.';
export const VOIDED = 'Lo anularon en tu sección: ya no cuenta y no puedes seguir respondiendo. En Evaluar verás si puedes presentar la evaluación otra vez.';
export const refusalText = (reason: string) => `Tu intento no se aceptó. ${reason}`;
/** "No se aceptaron 2 de tus respuestas: cuentan como falladas. Los datos de este cambio no son válidos." */
export function rejectionText({ answers, isEnd, reasons }: Rejection): string {
  return [
    ...(answers === 0 ? [] : [answers === 1 ? 'No se aceptó 1 de tus respuestas: cuenta como fallada.' : `No se aceptaron ${answers} de tus respuestas: cuentan como falladas.`]),
    ...(isEnd ? ['No se aceptó el cierre de tu intento, así que no se calificó. Avisa a tu profesor.'] : []),
    ...reasons,
  ].join(' ');
}

export const RETAKE_AFTER_PLAN = 'Al completarlo se habilita tu segunda oportunidad.';
export const retakeAfterSync = (title: string) => `Conéctate a internet para habilitar tu segunda oportunidad en ${title}.`;

const FAILED_WITHOUT_MARK = (n: number) => (n === 1 ? '1 pregunta sin opción marcada: cuenta como fallada' : `${n} preguntas sin opción marcada: cuentan como falladas`);

/** Results: what the end of the time did with the answers; null when it was not the time. */
export function timeOutText(timeOut: TimeOut | null): string | null {
  if (!timeOut) return null;
  const { total, unanswered, failed, marked, lastMarked } = timeOut;
  if (total) {
    return ['Se acabó el tiempo.', ...(lastMarked ? ['Contó la opción que tenías marcada.'] : []), ...(unanswered ? ['Las preguntas sin responder cuentan como falladas.'] : [])].join(' ');
  }
  return [
    ...(marked ? [`Se acabó el tiempo en ${marked === 1 ? '1 pregunta: contó la opción que tenías marcada' : `${marked} preguntas: contó la opción que tenías marcada en cada una`}.`] : []),
    ...(failed ? [`Se acabó el tiempo en ${FAILED_WITHOUT_MARK(failed)}.`] : []),
  ].join(' ');
}

/** On the next question: `n` questions ran out of time since the last one seen, and the last of them had an option marked. */
export function timeOverText(n: number, hadOption: boolean): string {
  if (n > 1) return `Se acabó el tiempo en ${n} preguntas. Solo cuentan las que tenían una opción marcada.`;
  return hadOption
    ? 'Se acabó el tiempo de la pregunta anterior: contó la opción que tenías marcada.'
    : 'Se acabó el tiempo de la pregunta anterior sin ninguna opción marcada: cuenta como fallada.';
}

/** Why the failed questions are not shown yet. */
export const FAILED_WAIT = {
  attempts: 'Verás cuáles fallaste cuando ya no te quede otro intento.',
  sync: 'Verás cuáles fallaste cuando se envíen tus respuestas.',
};

export const planProgressText = ({ done, total }: ReinforcementPlan) => `${done} de ${plural(total, 'tarjeta repasada', 'tarjetas repasadas')}`;

/** The last day whose cards a session of the plan takes: today or, when nothing is left for today, the next one with cards. */
export const sessionDay = ({ day, pending }: ReinforcementPlan) => Math.max(day, pending[0]?.day ?? day);

/** What the button of the plan does and, when today's cards are done, when the next ones are due. */
export function planAction(plan: ReinforcementPlan): { label: string; note: string | null } {
  const next = sessionDay(plan);
  if (next === plan.day) return { label: 'Empezar refuerzo', note: null };
  const wait = next - plan.day;
  return { label: `Adelantar el día ${next}`, note: `Por hoy terminaste. Las siguientes tocan ${wait === 1 ? 'mañana' : `en ${wait} días`}.` };
}
