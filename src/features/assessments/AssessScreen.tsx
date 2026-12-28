// Pantalla 12 · Evaluar (CU-13, CU-14, RF-17, RF-27, RF-33). Visual reference: design/pantallas_png/12_Evaluar.png
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { Notice } from '../../components/Notice';
import { colors, fonts, radius } from '../../theme';
import { EmptyState, LoadGate, type Loaded, SectionTitle, TeacherFrame } from '../teacher/parts';
import type { AssessmentSummary } from './assessmentList';
import { ADJUSTED, CLOCK_RUNNING, decimalText, ELSEWHERE, factsText, percentText, phaseText, presentedText, refusalText } from './assessmentTexts';
import type { AttemptResult } from './attemptResults';

type Props = {
  /** `at`: when it was read; the dates are told from it. */
  state: Loaded<{ assessments: AssessmentSummary[]; results: AttemptResult[]; at: Date }>;
  onRetry: () => void;
  /** Starts the assessment, or goes on with the attempt in progress. */
  onOpen: (assessmentId: number) => void;
  onOpenResult: (attemptId: string) => void;
  /** Why the last one could not be opened. */
  error: string | null;
};

export function AssessScreen({ state, onRetry, onOpen, onOpenResult, error }: Props) {
  return (
    <TeacherFrame title="Evaluar" inTabs>
      {error ? <Notice tone="error" message={error} /> : null}
      <LoadGate state={state} onRetry={onRetry}>
        {({ assessments, results, at }) => {
          const current = assessments.filter((a) => a.phase === 'in_progress' || a.phase === 'open' || a.phase === 'upcoming');
          const closed = assessments.filter((a) => a.phase === 'closed');
          return (
            <>
              {current.length === 0 ? (
                <EmptyState
                  title="No tienes evaluaciones pendientes"
                  message="Cuando se publique una en tus secciones aparecerá aquí. Podrás presentarla también sin conexión."
                />
              ) : null}
              {current.map((a) => (
                <CurrentCard key={a.assessmentId} assessment={a} now={at} onOpen={() => onOpen(a.assessmentId)} />
              ))}
              {closed.length ? <SectionTitle>Cerradas</SectionTitle> : null}
              {closed.map((a) => (
                <ClosedRow key={a.assessmentId} assessment={a} now={at} />
              ))}
              {results.length ? <SectionTitle>Historial</SectionTitle> : null}
              {results.map((r) => (
                <ResultRow key={r.attemptId} result={r} now={at} onPress={() => onOpenResult(r.attemptId)} />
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
function CurrentCard({ assessment, now, onOpen }: CardProps & { onOpen: () => void }) {
  const { isElsewhere } = assessment;
  const waiting = assessment.phase === 'upcoming' || isElsewhere;
  const running = assessment.phase === 'in_progress' && !isElsewhere && !assessment.isPaused && (assessment.limits.totalMs ?? assessment.limits.questionMs) !== null;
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
      {isElsewhere ? <Text style={[styles.phase, text]}>{ELSEWHERE}</Text> : null}
      {running ? <Text style={[styles.phase, text]}>{CLOCK_RUNNING}</Text> : null}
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
function ResultRow({ result, now, onPress }: { result: AttemptResult; now: Date; onPress: () => void }) {
  const { title, number, masteryPct, grade, counts } = result;
  const lines = [`Intento ${number} · ${percentText(masteryPct)} de dominio`, presentedText(result, now), ...(counts ? [COUNTS] : [])];
  const spokenGrade = grade === null ? [] : [`Nota ${decimalText(grade)} de 20`];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, ...lines, ...spokenGrade].join('. ')}
      accessibilityHint="Abre sus resultados"
      onPressIn={tapFeedback}
      onPress={onPress}
      style={({ pressed }) => [styles.row, styles.result, pressed && styles.pressed]}
    >
      <View style={styles.resultText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {lines.map((line) => (
          <Text key={line} style={styles.rowText}>
            {line}
          </Text>
        ))}
      </View>
      {grade === null ? null : <Text style={styles.grade}>{decimalText(grade)}</Text>}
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
  row: { gap: 3, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  resultText: { flex: 1, gap: 3 },
  pressed: { opacity: 0.7 },
  grade: { fontFamily: fonts.displaySemi, fontSize: 20, color: colors.textOnDark },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnDark },
  rowText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
});
