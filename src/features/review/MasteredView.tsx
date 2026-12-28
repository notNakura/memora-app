// Pantalla 16 · Unidad dominada (CU-15, RF-22), inside the review: the session goes on where it was.
// Visual reference: design/pantallas_png/16_Unidad_dominada.png
import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Button3D } from '../../components/Button3D';
import { Memo } from '../../components/Memo';
import type { MasteredUnit } from '../../services/review/mastery';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { plural } from './reviewTexts';

// It does not promise that they stay mastered: a forgotten card stops being it.
const REACHED = 'Llegaste al 100 %. Mientras recuerdes estas tarjetas, las repasarás cada vez menos.';

const nextText = ({ nextNumber, subjectCode }: MasteredUnit) =>
  nextNumber === null
    ? `Ahora mismo dominas todas las unidades que estudias de ${subjectCode}.`
    : `Lo siguiente es la Unidad ${nextNumber}: sus tarjetas saldrán en tus repasos.`;

export function MasteredView({ unit, onContinue }: { unit: MasteredUnit; onContinue: () => void }) {
  const title = `¡Unidad ${unit.number} dominada!`;
  const next = nextText(unit);
  useEffect(() => AccessibilityInfo.announceForAccessibility(`${title} ${REACHED} ${next}`), [title, next]);
  return (
    <View style={styles.box}>
      <Confetti />
      <View style={styles.center}>
        <View style={styles.memo}>
          <Memo pose="celebrating" size={220} />
        </View>
        <Text accessibilityRole="header" accessibilityLabel={title} style={styles.title}>
          {`¡Unidad ${unit.number}\ndominada!`}
        </Text>
        <Text style={styles.text}>{REACHED}</Text>
        <View style={styles.chips}>
          <Text style={styles.chip}>{unit.subjectCode}</Text>
          <Text style={styles.chip}>{plural(unit.total, 'tarjeta', 'tarjetas')}</Text>
        </View>
        <Text style={styles.next}>{next}</Text>
      </View>
      <Button3D label="Continuar" tone="amber" onPress={onContinue} />
    </View>
  );
}

/** Still, so it needs nothing for "reduce motion". */
function Confetti() {
  return (
    <View aria-hidden style={styles.confetti}>
      <Svg width={350} height={320} viewBox="20 40 350 320">
        <Path d="M40 110Q42.2 117.8 50 120Q42.2 122.2 40 130Q37.8 122.2 30 120Q37.8 117.8 40 110Z" fill={colors.amber} />
        <Path d="M330 77Q332.86 87.14 343 90Q332.86 92.86 330 103Q327.14 92.86 317 90Q327.14 87.14 330 77Z" fill={colors.teal} />
        <Path d="M345 292Q346.76 298.24 353 300Q346.76 301.76 345 308Q343.24 301.76 337 300Q343.24 298.24 345 292Z" fill={colors.white} />
        <Path d="M40 323Q41.54 328.46 47 330Q41.54 331.54 40 337Q38.46 331.54 33 330Q38.46 328.46 40 323Z" fill={colors.teal} />
        <Path d="M200 44Q201.32 48.68 206 50Q201.32 51.32 200 56Q198.68 51.32 194 50Q198.68 48.68 200 44Z" fill={colors.white} />
        <Rect x="76" y="60" width="10" height="18" rx="3" fill={colors.teal} transform="rotate(30 81 69)" />
        <Rect x="330" y="200" width="10" height="18" rx="3" fill={colors.amber} transform="rotate(-25 335 209)" />
        <Rect x="40" y="230" width="10" height="18" rx="3" fill="#D6DAEA" transform="rotate(60 45 239)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, gap: spacing.block },
  confetti: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  memo: {
    width: 230,
    height: 230,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 115,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: colors.surface,
  },
  title: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, textAlign: 'center', color: colors.textOnDark },
  text: { ...typography.body, lineHeight: 24, maxWidth: 320, textAlign: 'center', color: colors.textSecondaryOnDark },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    overflow: 'hidden',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: colors.surface,
    fontFamily: fonts.bodySemi,
    fontSize: 14,
    color: colors.textOnDark,
  },
  next: { ...typography.bodyStrong, lineHeight: 24, maxWidth: 320, textAlign: 'center' },
});
