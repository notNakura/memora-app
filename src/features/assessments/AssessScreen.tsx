// Pantalla 12 · Evaluar (CU-13, CU-14, RF-17, RF-27, RF-32, RF-33). Visual reference: design/pantallas_png/12_Evaluar.png
import { Fragment } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { Notice } from '../../components/Notice';
import type { Rejection } from '../../services/sync/refusedAttempts';
import { base3D, colors, fonts, radius } from '../../theme';
import { EmptyState, LoadGate, type Loaded, SectionTitle, TeacherFrame } from '../teacher/parts';
import type { AssessmentSummary } from './assessmentList';
import { gradeText } from '../teacher-grades/texts';
import { ADJUSTED, CLOCK_RUNNING, decimalText, ELSEWHERE, ELSEWHERE_CLOSED, factsText, PAUSED, percentText, phaseText, planAction, planProgressText, presentedText, refusalText, rejectionText, RETAKE_AFTER_PLAN, retakeAfterSync } from './assessmentTexts';
import type { AttemptResult } from './attemptResults';
import { forToday } from './pendingWork';

type Props = {
  /** `at`: when it was read; the dates are told from it. */
  state: Loaded<{ assessments: AssessmentSummary[]; results: AttemptResult[]; rejections: Map<string, Rejection>; isSuspended: boolean; at: Date }>;
  onRetry: () => void;
  /** Opens its rules, or goes on with the attempt in progress. */
  onOpen: (assessment: AssessmentSummary) => void;
  onOpenResult: (attemptId: string) => void;
  onStartPlan: (attemptId: string) => void;
  /** Why the last one could not be opened. */
  error: string | null;
};

export function AssessScreen({ state, onRetry, onOpen, onOpenResult, onStartPlan, error }: Props) {
  return (
    <TeacherFrame title="Evaluar" inTabs>
      {error ? <Notice tone="error" message={error} /> : null}
      <LoadGate state={state} onRetry={onRetry}>
        {({ assessments, results, rejections, isSuspended, at }) => {
          const current = assessments.filter((a) => a.phase === 'in_progress' || a.phase === 'open' || a.phase === 'upcoming');
          const plans = results.filter((r) => r.plan?.pending.length);
          // The number of the tab counts the first ones.
          const today = isSuspended ? { assessments: [], results: [] } : forToday({ assessments: current, results: plans });
          const groups = [
            { title: 'Para hacer hoy', items: today },
            { title: isSuspended ? 'Pendientes' : 'Más adelante o en otro teléfono', items: { assessments: current.filter((a) => !today.assessments.includes(a)), results: plans.filter((r) => !today.results.includes(r)) } },
          ];
          const waiting = results.filter((r) => r.retake === 'after_sync');
          const closed = assessments.filter((a) => a.phase === 'closed');
          return (
            <>
              {current.length + plans.length === 0 ? (
                <EmptyState
                  title="No tienes evaluaciones pendientes"
                  message="Cuando se publique una en tus secciones aparecerá aquí. Podrás presentarla también sin conexión."
                />
              ) : null}
              {groups.map(({ title, items }) =>
                items.assessments.length + items.results.length === 0 ? null : (
                  <Fragment key={title}>
                    <SectionTitle>{title}</SectionTitle>
                    {items.assessments.map((a) => (
                      <CurrentCard key={a.assessmentId} assessment={a} rejection={a.phase === 'in_progress' ? rejections.get(a.attemptId!) : undefined} now={at} onOpen={() => onOpen(a)} />
                    ))}
                    {items.results.map((r) => (
                      <PlanCard key={r.attemptId} result={r} onStart={() => onStartPlan(r.attemptId)} />
                    ))}
                  </Fragment>
                ),
              )}
              {waiting.map((r) => (
                <Notice key={r.attemptId} message={retakeAfterSync(r.title)} />
              ))}
              {closed.length ? <SectionTitle>Cerradas</SectionTitle> : null}
              {closed.map((a) => (
                <ClosedRow key={a.assessmentId} assessment={a} now={at} />
              ))}
              {results.length ? <SectionTitle>Historial</SectionTitle> : null}
              {results.map((r) => (
                <ResultRow key={r.attemptId} result={r} refusal={refusalAfter(r, assessments)} rejection={rejections.get(r.attemptId)} now={at} onPress={() => onOpenResult(r.attemptId)} />
              ))}
            </>
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

type CardProps = { assessment: AssessmentSummary; now: Date };

/** Teal when it can be presented now; dark while it has not opened or when it goes on in another phone. */
export function CurrentCard({ assessment, rejection, now, onOpen }: CardProps & { rejection?: Rejection; onOpen: () => void }) {
  const { isElsewhere } = assessment;
  const waiting = assessment.phase === 'upcoming' || isElsewhere;
  const isTimed = assessment.phase === 'in_progress' && !isElsewhere && (assessment.limits.totalMs ?? assessment.limits.questionMs) !== null;
  const text = { color: waiting ? colors.textOnDark : colors.textOnLight };
  return (
    <Card3D tone={waiting ? 'dark' : 'teal'} contentStyle={styles.card}>
      <Text style={[styles.phase, text]}>{phaseText(assessment, now)}</Text>
      <Text accessibilityRole="header" style={[styles.title, text]}>
        {assessment.title}
      </Text>
      <Text style={[styles.facts, text]}>{assessment.subjectName}</Text>
      <Text style={[styles.facts, text]}>{factsText(assessment)}</Text>
      {assessment.isAdjusted ? <Text style={[styles.phase, text]}>{ADJUSTED}</Text> : null}
      {assessment.refusal !== null ? <Text style={[styles.phase, text]}>{refusalText(assessment.refusal)}</Text> : null}
      {rejection ? <Text style={[styles.phase, text]}>{rejectionText(rejection)}</Text> : null}
      {isElsewhere ? <Text style={[styles.phase, text]}>{ELSEWHERE}</Text> : null}
      {isElsewhere && assessment.closesAt && assessment.closesAt <= now ? <Text style={[styles.phase, text]}>{ELSEWHERE_CLOSED}</Text> : null}
      {isTimed ? <Text style={[styles.phase, text]}>{assessment.isPaused ? PAUSED : CLOCK_RUNNING}</Text> : null}
      {waiting ? null : (
        <Button3D
          label={assessment.phase === 'open' ? 'Empezar' : 'Continuar'}
          accessibilityLabel={`${assessment.phase === 'open' ? 'Empezar' : 'Continuar'} ${assessment.title}`}
          size="secondary"
          onPress={onOpen}
          style={styles.action}
        />
      )}
    </Card3D>
  );
}

/** Progress of a reinforcement plan (RF-32). The bar repeats the numbers. */
export function PlanCard({ result: { title, plan, retake, isSuspended }, onStart }: { result: AttemptResult; onStart: () => void }) {
  if (!plan) return null;
  const { label, note } = planAction(plan);
  return (
    <Card3D tone="dark" contentStyle={styles.card}>
      <View style={styles.planHeader}>
        <Text accessibilityRole="header" style={styles.planTitle}>
          Plan de refuerzo
        </Text>
        {plan.days > 1 ? <Text style={styles.planDay}>{`Día ${plan.day} de ${plan.days}`}</Text> : null}
      </View>
      <Text style={styles.planText}>{`${title} · ${planProgressText(plan)}`}</Text>
      <View style={styles.track} aria-hidden>
        <View style={[styles.fill, { width: `${(100 * plan.done) / plan.total}%` }]} />
      </View>
      {note ? <Text style={styles.planText}>{note}</Text> : null}
      {retake ? <Text style={styles.planNext}>{RETAKE_AFTER_PLAN}</Text> : null}
      {isSuspended ? null : <Button3D label={label} accessibilityLabel={`${label}: ${title}`} size="secondary" onPress={onStart} style={styles.action} />}
    </Card3D>
  );
}

/** Why a second attempt was refused, next to the first one. In the other phases its own card says it. */
const refusalAfter = ({ assessmentId, number }: AttemptResult, assessments: AssessmentSummary[]) =>
  number === 1 ? (assessments.find((a) => a.assessmentId === assessmentId && a.phase === 'presented')?.refusal ?? null) : null;

function ClosedRow({ assessment, now }: CardProps) {
  return (
    <View accessible style={styles.row}>
      <Text style={styles.rowTitle}>{assessment.title}</Text>
      <Text style={styles.rowText}>{phaseText(assessment, now)}</Text>
      <Text style={styles.rowText}>{factsText(assessment)}</Text>
      {assessment.refusal !== null ? <Text style={styles.rowText}>{refusalText(assessment.refusal)}</Text> : null}
    </View>
  );
}

/** One attempt with its result; it opens Resultados (14). */
type ResultRowProps = { result: AttemptResult; refusal: string | null; rejection?: Rejection; now: Date; onPress: () => void };

function ResultRow({ result, refusal, rejection, now, onPress }: ResultRowProps) {
  // The grade goes below, so that the texts keep the width.
  const isLarge = useWindowDimensions().fontScale > 1.4;
  const { title, number, masteryPct, grade, counts } = result;
  const lines = [`Intento ${number} · ${percentText(masteryPct)} de aciertos`, presentedText(result, now), ...(counts ? [COUNTS] : []), ...(refusal === null ? [] : [refusalText(refusal)]), ...(rejection ? [rejectionText(rejection)] : [])];
  const spokenGrade = grade === null ? [] : [`Nota ${decimalText(grade)} de 20`];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, ...lines, ...spokenGrade].join('. ')}
      accessibilityHint="Abre sus resultados"
      onPressIn={tapFeedback}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !isLarge && styles.result, pressed && styles.pressed]}
    >
      <View style={isLarge ? styles.resultLines : styles.resultText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {lines.map((line) => (
          <Text key={line} style={styles.rowText}>
            {line}
          </Text>
        ))}
      </View>
      {grade === null ? null : <Text style={styles.grade}>{gradeText(grade)}</Text>}
    </Pressable>
  );
}

const COUNTS = 'Este intento cuenta para tu nota';

const styles = StyleSheet.create({
  card: { gap: 6 },
  phase: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18 },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27 },
  facts: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  action: { alignSelf: 'flex-start', marginTop: 6 },
  planHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  planTitle: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 21, color: colors.textOnDark },
  planDay: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnDark },
  planText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
  track: { height: 8, marginVertical: 4, borderRadius: radius.pill, backgroundColor: base3D.dark },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.amber },
  planNext: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.mint },
  row: { gap: 3, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  resultText: { flex: 1, gap: 3 },
  resultLines: { gap: 3 },
  pressed: { opacity: 0.7 },
  grade: { fontFamily: fonts.displaySemi, fontSize: 20, color: colors.textOnDark },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnDark },
  rowText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
});
