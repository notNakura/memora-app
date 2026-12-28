// The four self-assessment buttons of screen 09, each with the interval that will be scheduled (none in free practice).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Surface3D, surfaceTones, type SurfaceTone } from '../../components/Surface3D';
import type { Rating, RatingPreview } from '../../services/review';
import { colors, depth, fonts, radius } from '../../theme';
import { intervalText } from './reviewTexts';

const RATINGS: Record<Rating, { label: string; tone: SurfaceTone }> = {
  1: { label: 'Otra vez', tone: 'dark' },
  2: { label: 'Difícil', tone: 'outline' },
  3: { label: 'Bien', tone: 'teal' },
  4: { label: 'Fácil', tone: 'amber' },
};

type Props = { previews: RatingPreview[]; from: Date; disabled: boolean; showIntervals?: boolean; onRate: (rating: Rating) => void };

export function RatingButtons({ previews, from, disabled, showIntervals = true, onRate }: Props) {
  return (
    <View style={styles.box}>
      <Text style={styles.question}>¿Qué tan bien la recordaste?</Text>
      <View style={styles.grid}>
        {previews.map((preview) => {
          const { label, tone } = RATINGS[preview.rating];
          const interval = showIntervals ? intervalText(preview, from) : null;
          const muted = tone === 'dark' || tone === 'outline';
          return (
            <Pressable
              key={preview.rating}
              accessibilityRole="button"
              accessibilityLabel={interval ? `${label}, ${interval}` : label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              // No tap vibration: each rating has its own once it is saved.
              onPress={() => onRate(preview.rating)}
              style={styles.cell}
            >
              {({ pressed }) => (
                <Surface3D tone={tone} depth={depth.button} radius={radius.pill} pressed={pressed} faceStyle={styles.face}>
                  <Text style={[styles.label, { color: surfaceTones[tone].text }]}>{label}</Text>
                  {interval ? (
                    <Text style={[styles.interval, { color: muted ? colors.textSecondaryOnDark : surfaceTones[tone].text }]}>{interval}</Text>
                  ) : null}
                </Surface3D>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12 },
  question: { textAlign: 'center', fontFamily: fonts.body, fontSize: 15, color: colors.textSecondaryOnDark },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: { flexBasis: '45%', flexGrow: 1 },
  face: { minHeight: 64, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontFamily: fonts.bodySemi, fontSize: 16, textAlign: 'center' },
  interval: { fontFamily: fonts.body, fontSize: 13, textAlign: 'center' },
});
