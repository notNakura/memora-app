// End of a session of the reinforcement plan: how it goes and what comes next (CU-14, RF-20, RF-32).
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Memo } from '../../components/Memo';
import { onSyncFinished } from '../../services/sync';
import { typography } from '../../theme';
import type { AttemptResult } from './attemptResults';
import { planAction, planProgressText, RETAKE_AFTER_PLAN, retakeAfterSync } from './assessmentTexts';

/** `isDue`: there are cards for today, because the day changed during the session or a sync brought them. */
function texts({ title, plan, retake, isSuspended }: AttemptResult): { title: string; lines: string[]; isDue?: boolean } {
  if (plan?.pending.length) {
    const { note } = planAction(plan);
    return {
      title: note ? '¡Refuerzo de hoy completo!' : 'Te quedan tarjetas por hoy',
      lines: [`Llevas ${planProgressText(plan)}.`, ...(note ? [note] : []), ...(retake ? [RETAKE_AFTER_PLAN] : [])],
      isDue: note === null && !isSuspended,
    };
  }
  const next = retake === 'ready' ? [`Ya puedes presentar ${title} otra vez desde Evaluar.`] : retake === 'after_sync' ? [retakeAfterSync(title)] : [];
  return { title: '¡Plan de refuerzo completo!', lines: ['Recordaste todas las tarjetas del plan.', ...next] };
}

type Props = {
  read: (now: Date) => Promise<AttemptResult | null>;
  /** Goes on with the cards of today. */
  onContinue: () => void;
  onExit: () => void;
};

export function PlanEnd({ read, onContinue, onExit }: Props) {
  const [result, setResult] = useState<AttemptResult | null>(null);
  useEffect(() => {
    let shown = true;
    const show = () =>
      read(new Date()).then(
        (found) => shown && setResult(found),
        () => undefined, // The answers are saved: only the message is missing.
      );
    void show();
    const stopSync = onSyncFinished(() => void show());
    return () => {
      shown = false;
      stopSync();
    };
  }, [read]);
  const { title, lines, isDue } = result?.plan ? texts(result) : { title: 'Refuerzo terminado', lines: ['Tus respuestas están guardadas.'], isDue: false };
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
      <View style={styles.actions}>
        {isDue ? <Button3D label="Seguir con las de hoy" onPress={onContinue} /> : null}
        <Button3D label="Listo" tone={isDue ? 'dark' : undefined} onPress={onExit} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, gap: 24 },
  actions: { gap: 12 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  title: { ...typography.title, textAlign: 'center' },
  line: { ...typography.body, lineHeight: 24, textAlign: 'center' },
});
