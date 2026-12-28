// Pantalla 14 · Resultados y plan de refuerzo (CU-14, RF-20, RF-21).
// Visual reference: design/pantallas_png/14_Resultados_y_plan_de_refuerzo.png
import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { Memo, type MemoPose } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { base3D, colors, fonts, radius, typography } from '../../theme';
import { plural } from '../review/reviewTexts';
import { EmptyState, LoadGate, type Loaded, TeacherFrame } from '../teacher/parts';
import { decimalText, goalText, percentText } from './assessmentTexts';
import type { AttemptResult } from './attemptResults';

const NOT_SENT = 'Resultado calculado en el teléfono. Se confirma cuando se envíen tus respuestas.';
const OUT_OF_TIME = 'Se acabó el tiempo. Las preguntas sin responder cuentan como falladas.';

type Props = { state: Loaded<{ result: AttemptResult | null; at: Date }>; onRetry: () => void; onExit: () => void };

export function ResultsScreen({ state, onRetry, onExit }: Props) {
  const result = state.status === 'ready' ? state.data.result : null;
  return (
    <TeacherFrame title="Resultados" subtitle={result ? `${result.title} · Intento ${result.number}` : undefined} onBack={onExit}>
      <LoadGate state={state} onRetry={onRetry}>
        {() => (result ? <Result result={result} /> : <EmptyState title="Este resultado ya no está en el teléfono" message="Vuelve a Evaluar para ver tu historial." />)}
      </LoadGate>
    </TeacherFrame>
  );
}

function Result({ result }: { result: AttemptResult }) {
  const { cards, updatesCards } = result;
  return (
    <>
      {result.ranOutOfTime ? <Notice message={OUT_OF_TIME} /> : null}
      {result.isEstimate ? <Notice message={NOT_SENT} /> : null}
      <Goal {...result} />
      {cards ? (
        <View style={styles.stats}>
          <Stat value={cards.right} color={colors.teal} label={rightText(cards.right, updatesCards)} />
          <Stat value={cards.failed} color={colors.textOnDark} label={failedText(cards.failed, updatesCards)} />
        </View>
      ) : null}
      {updatesCards ? null : <Text style={styles.note}>Esta evaluación no cambia tus tarjetas.</Text>}
      <Next result={result} />
      {result.grade === null ? null : <Text style={styles.note}>{`Nota de la evaluación: ${decimalText(result.grade)} / 20`}</Text>}
    </>
  );
}

function rightText(n: number, updatesCards: boolean) {
  if (!updatesCards) return n === 1 ? 'respuesta correcta' : 'respuestas correctas';
  return n === 1 ? 'tarjeta reforzada, se aleja en tu calendario' : 'tarjetas reforzadas, se alejan en tu calendario';
}
function failedText(n: number, updatesCards: boolean) {
  if (!updatesCards) return n === 1 ? 'respuesta fallada' : 'respuestas falladas';
  return n === 1 ? 'tarjeta vuelve a Aprendiendo' : 'tarjetas vuelven a Aprendiendo';
}

/** The number and the texts say everything: the bar is only drawn. */
function Goal({ masteryPct, minMastery }: Pick<AttemptResult, 'masteryPct' | 'minMastery'>) {
  return (
    <Card3D contentStyle={styles.card}>
      <View style={styles.goalRow}>
        <Text style={styles.goalLabel}>Cómo vas</Text>
        <Text style={styles.goalText}>{`Meta: ${percentText(minMastery)}`}</Text>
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

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  // One below the other with a large font, so that no word is cut.
  const isLarge = useWindowDimensions().fontScale > 1.4;
  return (
    <Card3D tone="dark" style={[styles.stat, isLarge && styles.wideStat]} contentStyle={styles.statFace}>
      <View accessible accessibilityLabel={`${value} ${label}`}>
        <Text style={[styles.statValue, { color }]}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </View>
    </Card3D>
  );
}

function Next({ result: { reached, plan, updatesCards } }: { result: AttemptResult }) {
  if (reached) {
    return <NextCard tone="teal" pose="celebrating" title="¡Meta alcanzada!" text="Sigue con tus repasos de Hoy para no olvidarlo." />;
  }
  if (plan) {
    const text = plan.cardCount === 1 ? 'Repasa la tarjeta fallada.' : `Repasa poco a poco las ${plan.cardCount} tarjetas falladas.`;
    return <NextCard pose="studying" title={`Plan de refuerzo de ${plural(plan.days, 'día', 'días')}`} text={text} />;
  }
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
  return (
    <Card3D tone={tone} contentStyle={styles.next}>
      <View style={styles.nextText}>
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
  wideStat: { flexBasis: '100%' },
  statFace: { paddingVertical: 16, paddingHorizontal: 14 },
  statValue: { fontFamily: fonts.display, fontSize: 40 },
  statLabel: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnDark },
  note: { ...typography.secondary, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  next: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 },
  nextText: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: 6 },
  nextLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textOnLight },
  nextTitle: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: colors.textOnLight },
  nextBody: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textOnLight },
  memo: { marginLeft: 'auto' },
});
