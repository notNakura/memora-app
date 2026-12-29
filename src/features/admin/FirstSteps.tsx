// "Primeros pasos" of a new institution (screen 34), until all of them are done.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapFeedback } from '../../components/feedback';
import { colors, fonts, radius, sizes } from '../../theme';
import { adminStyles } from './AdminFrame';
import type { Step } from './setupSteps';

export function FirstSteps({ steps, onOpen }: { steps: Step[]; onOpen: (step: Step) => void }) {
  const done = steps.filter((s) => s.isDone).length;
  const next = steps.find((s) => !s.isDone);
  if (!next) return null;
  return (
    <View style={adminStyles.panel}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          Primeros pasos
        </Text>
        <Text style={adminStyles.muted}>{`${done} de ${steps.length} listos`}</Text>
      </View>
      {steps.map((step, i) => (
        <Pressable
          key={step.title}
          accessibilityRole="button"
          accessibilityLabel={`Paso ${i + 1} de ${steps.length}: ${step.title}. ${step.isDone ? 'Listo' : 'Falta'}`}
          accessibilityHint={step === next ? step.how : undefined}
          onPressIn={tapFeedback}
          onPress={() => onOpen(step)}
          style={({ pressed }) => [styles.step, step === next && styles.next, pressed && styles.pressed]}
        >
          <View style={[styles.mark, step.isDone && styles.markDone, step === next && styles.markNext]}>
            <Text maxFontSizeMultiplier={1.3} style={[styles.number, (step.isDone || step === next) && styles.numberOnColor]}>
              {step.isDone ? '✓' : i + 1}
            </Text>
          </View>
          <View style={styles.texts}>
            <Text style={[styles.name, step.isDone && styles.nameDone]}>{step.title}</Text>
            {step === next ? <Text style={adminStyles.muted}>{step.how}</Text> : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  title: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: sizes.minTouch,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  next: { borderColor: colors.amber, paddingVertical: 12 },
  pressed: { opacity: 0.85 },
  mark: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markDone: { backgroundColor: colors.mint, borderColor: colors.mint },
  markNext: { backgroundColor: colors.amber, borderColor: colors.amber },
  number: { fontFamily: fonts.displaySemi, fontSize: 15, color: colors.textOnDark },
  numberOnColor: { color: colors.textOnLight },
  texts: { flex: 1, gap: 2 },
  name: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.textOnDark },
  nameDone: { color: colors.textSecondaryOnDark },
});
