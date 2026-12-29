// Pantalla 14 · Resultados y plan de refuerzo (CU-14, RF-20, RF-21).
// Visual reference: design/pantallas_png/14_Resultados_y_plan_de_refuerzo.png
import { type ReactNode, useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Memo, type MemoPose } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { READ_ONLY_MESSAGE } from '../../services/sync';
import type { Rejection } from '../../services/sync/refusedAttempts';
import { base3D, colors, fonts, radius, typography } from '../../theme';
import { EmptyState, LoadGate, type Loaded, TeacherFrame } from '../teacher/parts';
import { gradeText } from '../teacher-grades/texts';
import { goalText, percentText, planAction, planProgressText, rejectionText, RETAKE_AFTER_PLAN, timeOutText } from './assessmentTexts';
import type { AttemptResult } from './attemptResults';

const NOT_SENT = 'Resultado calculado en el teléfono. Se confirma cuando se envíen tus respuestas.';

type Props = { state: Loaded<{ result: AttemptResult | null; rejection?: Rejection; at: Date }>; onRetry: () => void; onStartPlan: () => void; onExit: () => void };

export function ResultsScreen({ state, onRetry, onStartPlan, onExit }: Props) {
  const result = state.status === 'ready' ? state.data.result : null;
  return (
    <TeacherFrame title="Resultados" subtitle={result ? `${result.title} · Intento ${result.number}` : undefined} onBack={onExit}>
      <LoadGate state={state} onRetry={onRetry}>
        {({ rejection }) => (result ? <Result result={result} rejection={rejection} onStartPlan={onStartPlan} /> : <EmptyState title="Este resultado ya no está en el teléfono" message="Vuelve a Evaluar para ver tu historial." />)}
      </LoadGate>
    </TeacherFrame>
  );
}

function Result({ result, rejection, onStartPlan }: { result: AttemptResult; rejection?: Rejection; onStartPlan: () => void }) {
  const { cards, updatesCards } = result;
  const timeOut = timeOutText(result);
  useEffect(() => {
    if (timeOut) AccessibilityInfo.announceForAccessibility(timeOut);
  }, [timeOut]);
  return (
    <>
      {timeOut ? <Notice message={timeOut} /> : null}
      {rejection ? <Notice tone="error" message={rejectionText(rejection)} /> : null}
      {result.isEstimate && !rejection?.isEnd ? <Notice message={NOT_SENT} /> : null}
      <Goal {...result} />
      {cards ? (
        <View style={styles.stats}>
          <Stat value={cards.right} color={colors.teal} label={rightText(cards.right, updatesCards)} />
          <Stat value={cards.failed} color={colors.textOnDark} label={failedText(cards.failed, updatesCards)} />
        </View>
      ) : null}
      {updatesCards ? null : <Text style={styles.note}>Esta evaluación no cambia tus tarjetas.</Text>}
      <Next result={result} onStartPlan={onStartPlan} />
      {result.isSuspended ? <Notice message={READ_ONLY_MESSAGE} /> : null}
      {result.grade === null ? null : <Text style={styles.note}>{`Nota de la evaluación: ${gradeText(result.grade)}`}</Text>}
    </>
  );
}

function rightText(n: number, updatesCards: boolean) {
  if (n === 0) return 'respuestas correctas: repasar te ayudará a recordarlas';
  const right = n === 1 ? 'respuesta correcta' : 'respuestas correctas';
  return updatesCards ? `${right}: verás ${n === 1 ? 'esa tarjeta' : 'esas tarjetas'} menos seguido` : right;
}
function failedText(n: number, updatesCards: boolean) {
  if (n === 0) return 'respuestas falladas: respondiste todas bien';
  const failed = n === 1 ? 'respuesta fallada' : 'respuestas falladas';
  return updatesCards ? `${failed}: verás ${n === 1 ? 'esa tarjeta' : 'esas tarjetas'} más seguido` : failed;
}

/** The number and the texts say everything: the bar is only drawn. */
function Goal({ masteryPct, minMastery }: Pick<AttemptResult, 'masteryPct' | 'minMastery'>) {
  return (
    <Card3D contentStyle={styles.card}>
      <View style={styles.goalRow}>
        <Text style={styles.goalLabel}>Cómo vas</Text>
        <Text style={styles.goalText}>{`Meta: ${percentText(minMastery)} de aciertos`}</Text>
      </View>
      <Text style={styles.mastery}>{percentText(masteryPct)}</Text>
      <View aria-hidden style={styles.track}>
        <View style={[styles.fill, { width: `${masteryPct}%` }]} />
        <View style={[styles.mark, { left: `${minMastery}%` }]} />
      </View>
      <Text style={styles.goalText}>{goalText({ masteryPct, minMastery })}</Text>
    </Card3D>
  );
}

/** With a large font the columns go one below the other, so that no word or button is cut. */
const useIsLargeFont = () => useWindowDimensions().fontScale > 1.4;

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  const isLarge = useIsLargeFont();
  return (
    <Card3D tone="dark" style={[styles.stat, isLarge && styles.wide]} contentStyle={styles.statFace}>
      <View accessible accessibilityLabel={`${value} ${label}`}>
        <Text style={[styles.statValue, { color }]}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </View>
    </Card3D>
  );
}

function Next({ result, onStartPlan }: { result: AttemptResult; onStartPlan: () => void }) {
  const { reached, plan, retake, updatesCards } = result;
  if (reached) {
    return <NextCard tone="teal" pose="celebrating" title="¡Meta alcanzada!" text="Sigue con tus repasos de Hoy para no olvidarlo." />;
  }
  if (retake === 'ready') {
    return <NextCard pose="hello" title="Segunda oportunidad" text="Ya puedes presentarla otra vez desde Evaluar. Para la nota vale tu mejor intento." />;
  }
  if (retake === 'after_sync') {
    return <NextCard pose="resting" title="Segunda oportunidad" text="Conéctate a internet para habilitarla." />;
  }
  if (plan?.pending.length) {
    const { label, note } = planAction(plan);
    const cards = plan.total === 1 ? 'Repasa la tarjeta que fallaste.' : `Repasa poco a poco las ${plan.total} tarjetas que fallaste.`;
    return (
      <NextCard
        pose="studying"
        title={plan.days === 1 ? 'Plan de refuerzo' : `Plan de refuerzo de ${plan.days} días`}
        text={[note ?? cards, ...(plan.done ? [`Llevas ${planProgressText(plan)}.`] : []), ...(retake ? [RETAKE_AFTER_PLAN] : [])].join(' ')}
      >
        {result.isSuspended ? null : <Button3D label={label} size="secondary" tone="ink" onPress={onStartPlan} style={styles.action} />}
      </NextCard>
    );
  }
  if (plan) return <NextCard pose="celebrating" title="Plan de refuerzo completo" text="Sigue con tus repasos de Hoy para no olvidarlo." />;
  return (
    <NextCard
      pose="studying"
      title="Repasa lo que fallaste"
      text={updatesCards ? 'Las tarjetas falladas vuelven a tus repasos de Hoy.' : 'Abre en Mazos el mazo de esta evaluación.'}
    />
  );
}

type NextProps = { tone?: 'amber' | 'teal'; pose: MemoPose; title: string; text: string; children?: ReactNode };

function NextCard({ tone = 'amber', pose, title, text, children }: NextProps) {
  const isLarge = useIsLargeFont();
  return (
    <Card3D tone={tone} contentStyle={styles.next}>
      <View style={[styles.nextText, isLarge && styles.wide]}>
        <Text style={styles.nextLabel}>Qué sigue</Text>
        <Text accessibilityRole="header" style={styles.nextTitle}>
          {title}
        </Text>
        <Text style={styles.nextBody}>{text}</Text>
        {children}
      </View>
      <Memo pose={pose} tone="white" size={96} style={styles.memo} />
    </Card3D>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  goalRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  goalLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnLight },
  goalText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnLight },
  mastery: { fontFamily: fonts.display, fontSize: 56, color: colors.textOnLight },
  track: { height: 12, marginVertical: 6, borderRadius: radius.pill, backgroundColor: base3D.white },
  fill: { height: 12, borderRadius: radius.pill, backgroundColor: colors.textOnLight },
  mark: { position: 'absolute', top: -6, width: 3, height: 24, marginLeft: -3, borderRadius: 2, backgroundColor: colors.warningOnLight },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { flexGrow: 1, flexBasis: 150 },
  wide: { flexBasis: '100%' },
  statFace: { paddingVertical: 16, paddingHorizontal: 14 },
  statValue: { fontFamily: fonts.display, fontSize: 40 },
  statLabel: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnDark },
  note: { ...typography.secondary, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  next: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 },
  nextText: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: 6 },
  nextLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textOnLight },
  nextTitle: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: colors.textOnLight },
  nextBody: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textOnLight },
  action: { alignSelf: 'flex-start', marginTop: 6 },
  memo: { marginLeft: 'auto' },
});
