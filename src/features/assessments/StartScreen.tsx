// "Antes de empezar" (CU-13): the rules of an assessment, between Evaluar (12) and its first question (13). Its clock
// has not started: going back does not use the attempt. Visual reference: design/pantallas_png/12b_Antes_de_empezar.png
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Notice } from '../../components/Notice';
import { colors, fonts, radius, typography } from '../../theme';
import { plural } from '../review/reviewTexts';
import { EmptyState, LoadGate, type Loaded, TeacherFrame } from '../teacher/parts';
import type { AssessmentSummary } from './assessmentList';
import { ADJUSTED, phaseText, rulesOf } from './assessmentTexts';

type Props = {
  /** `assessment`: null when it is no longer on the phone. */
  state: Loaded<{ assessment: AssessmentSummary | null; at: Date }>;
  onRetry: () => void;
  onStart: () => void;
  onExit: () => void;
  /** Why it could not start. */
  error: string | null;
};

export function StartScreen({ state, onRetry, onStart, onExit, error }: Props) {
  return (
    <TeacherFrame title="Antes de empezar" onBack={onExit}>
      {error ? <Notice tone="error" message={error} /> : null}
      <LoadGate state={state} onRetry={onRetry}>
        {({ assessment, at }) =>
          assessment?.phase === 'open' ? (
            <Rules assessment={assessment} now={at} onStart={onStart} />
          ) : (
            <EmptyState title="Ahora no puedes empezarla" message={assessment ? `${assessment.title}. ${phaseText(assessment, at)}.` : 'Esta evaluación ya no está disponible.'} />
          )
        }
      </LoadGate>
    </TeacherFrame>
  );
}

function Rules({ assessment, now, onStart }: { assessment: AssessmentSummary; now: Date; onStart: () => void }) {
  return (
    <>
      <Card3D tone="teal" contentStyle={styles.card}>
        <Text style={styles.small}>{phaseText(assessment, now)}</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {assessment.title}
        </Text>
        <Text style={styles.facts}>{`${assessment.subjectName} · ${plural(assessment.questionCount, 'pregunta', 'preguntas')}`}</Text>
        {assessment.isAdjusted ? <Text style={styles.small}>{ADJUSTED}</Text> : null}
      </Card3D>
      <View style={styles.rules}>
        {rulesOf(assessment).map(({ title, text }) => (
          <View key={title} accessible style={styles.rule}>
            <Text style={styles.ruleTitle}>{title}</Text>
            <Text style={styles.ruleText}>{text}</Text>
          </View>
        ))}
      </View>
      <Button3D label="Empezar ahora" onPress={onStart} />
      <Text style={styles.note}>Si vuelves atrás ahora, no gastas el intento.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6 },
  small: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, color: colors.textOnLight },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27, color: colors.textOnLight },
  facts: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textOnLight },
  rules: { gap: 2, borderRadius: radius.field, overflow: 'hidden' },
  rule: { gap: 3, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: colors.surface },
  ruleTitle: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnDark },
  ruleText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnDark },
  note: { ...typography.secondary, textAlign: 'center' },
});
