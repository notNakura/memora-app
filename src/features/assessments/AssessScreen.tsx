// Pantalla 12 · Evaluar (CU-13, RF-17, RF-27). Visual reference: design/pantallas_png/12_Evaluar.png
// The reinforcement plan and the results of each attempt are not here yet: they come with Resultados (14).
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Notice } from '../../components/Notice';
import { colors, fonts, radius } from '../../theme';
import { EmptyState, LoadGate, type Loaded, SectionTitle, TeacherFrame } from '../teacher/parts';
import type { AssessmentSummary } from './assessmentList';
import { ADJUSTED, CLOCK_RUNNING, ELSEWHERE, factsText, phaseText, refusalText } from './assessmentTexts';

type Props = {
  /** `at`: when it was read; the dates are told from it. */
  state: Loaded<{ assessments: AssessmentSummary[]; at: Date }>;
  onRetry: () => void;
  /** Starts the assessment, or goes on with the attempt in progress. */
  onOpen: (assessmentId: number) => void;
  /** Why the last one could not be opened. */
  error: string | null;
};

export function AssessScreen({ state, onRetry, onOpen, error }: Props) {
  return (
    <TeacherFrame title="Evaluar" inTabs>
      {error ? <Notice tone="error" message={error} /> : null}
      <LoadGate state={state} onRetry={onRetry}>
        {({ assessments, at }) => {
          const current = assessments.filter((a) => a.phase === 'in_progress' || a.phase === 'open' || a.phase === 'upcoming');
          const presented = assessments.filter((a) => a.phase === 'presented');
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
              <Rows title="Presentadas" assessments={presented} now={at} />
              <Rows title="Cerradas" assessments={closed} now={at} />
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

function Rows({ title, assessments, now }: { title: string; assessments: AssessmentSummary[]; now: Date }) {
  if (assessments.length === 0) return null;
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      {assessments.map((a) => (
        <View key={a.assessmentId} accessible style={styles.row}>
          <Text style={styles.rowTitle}>{a.title}</Text>
          <Text style={styles.rowText}>{phaseText(a, now)}</Text>
          <Text style={styles.rowText}>{factsText(a)}</Text>
          {a.refusal !== null ? <Text style={styles.rowText}>{refusalText(a.refusal)}</Text> : null}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6 },
  phase: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18 },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27 },
  facts: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  action: { alignSelf: 'flex-start', marginTop: 6 },
  row: { gap: 3, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnDark },
  rowText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
});
