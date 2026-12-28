// Pantalla 12 · Evaluar (CU-13, RF-17, RF-27). Visual reference: design/pantallas_png/12_Evaluar.png
// The reinforcement plan and the results of each attempt are not here yet: they come with Resultados (14).
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { colors, fonts, radius } from '../../theme';
import { EmptyState, LoadGate, type Loaded, SectionTitle, TeacherFrame } from '../teacher/parts';
import type { AssessmentSummary } from './assessmentList';
import { ADJUSTED, factsText, phaseText } from './assessmentTexts';

type Props = {
  /** `at`: when it was read; the dates are told from it. */
  state: Loaded<{ assessments: AssessmentSummary[]; at: Date }>;
  onRetry: () => void;
};

export function AssessScreen({ state, onRetry }: Props) {
  return (
    <TeacherFrame title="Evaluar" inTabs>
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
                <CurrentCard key={a.assessmentId} assessment={a} now={at} />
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

/** Teal when it can be presented now; dark while it has not opened. */
function CurrentCard({ assessment, now }: CardProps) {
  const waiting = assessment.phase === 'upcoming';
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
  row: { gap: 3, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnDark },
  rowText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
});
