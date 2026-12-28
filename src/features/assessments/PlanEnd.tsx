// End of a session of the reinforcement plan: how it goes and what comes next (CU-14, RF-20, RF-32).
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Memo } from '../../components/Memo';
import { typography } from '../../theme';
import type { AttemptResult } from './attemptResults';
import { planAction, planProgressText, RETAKE_AFTER_PLAN, retakeAfterSync } from './assessmentTexts';

function texts({ title, plan, retake }: AttemptResult): { title: string; lines: string[] } {
  if (plan?.pending.length) {
    const { note } = planAction(plan);
    return {
      title: note ? '¡Refuerzo de hoy completo!' : 'Te quedan tarjetas por hoy',
      lines: [`Llevas ${planProgressText(plan)}.`, ...(note ? [note] : []), ...(retake ? [RETAKE_AFTER_PLAN] : [])],
    };
  }
  const next = retake === 'ready' ? [`Ya puedes presentar ${title} otra vez desde Evaluar.`] : retake === 'after_sync' ? [retakeAfterSync(title)] : [];
  return { title: '¡Plan de refuerzo completo!', lines: ['Recordaste todas las tarjetas del plan.', ...next] };
}

type Props = { read: (now: Date) => Promise<AttemptResult | null>; onExit: () => void };

export function PlanEnd({ read, onExit }: Props) {
  const [result, setResult] = useState<AttemptResult | null>(null);
  useEffect(() => {
    let shown = true;
    read(new Date()).then(
      (found) => shown && setResult(found),
      () => undefined, // The answers are saved: only the message is missing.
    );
    return () => {
      shown = false;
    };
  }, [read]);
  const { title, lines } = result?.plan ? texts(result) : { title: 'Refuerzo terminado', lines: ['Tus respuestas están guardadas.'] };
  return (
    <View style={styles.box}>
      <View style={styles.center}>
        <Memo pose="celebrating" size={150} />
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {lines.map((line) => (
          <Text key={line} style={styles.line}>
            {line}
          </Text>
        ))}
      </View>
      <Button3D label="Listo" onPress={onExit} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, gap: 24 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  title: { ...typography.title, textAlign: 'center' },
  line: { ...typography.body, lineHeight: 24, textAlign: 'center' },
});
