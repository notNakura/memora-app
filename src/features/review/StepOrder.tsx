// Steps of an "ordenar" card (CU-10): tapping them in order gives each one its number, and tapping a numbered one takes
// it away. The steps never move, so neither the finger nor the screen reader loses its place.
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { tapFeedback } from '../../components/feedback';
import { Surface3D } from '../../components/Surface3D';
import { colors, depth, fonts, radius } from '../../theme';
import { placeStep, type StepPlaces } from './cardContent';

type Props = { steps: string[]; places: StepPlaces; onChange: (places: StepPlaces) => void };

export function StepOrder({ steps, places, onChange }: Props) {
  const free = places.indexOf(null) + 1;
  const toggle = (index: number) => {
    const next = placeStep(places, index);
    const place = next.indexOf(index) + 1;
    const last = place > 0 && !next.includes(null);
    AccessibilityInfo.announceForAccessibility(
      place ? `Paso ${place}: ${steps[index]}.${last ? ' Ya puedes comprobar.' : ''}` : `${steps[index]}, sin número.`,
    );
    onChange(next);
  };
  return (
    <View style={styles.box}>
      <Text style={styles.help}>Toca los pasos en orden. Para corregir, toca uno con número y se lo quitas.</Text>
      {steps.map((step, index) => {
        const place = places.indexOf(index) + 1;
        const color = place ? colors.textOnLight : colors.textOnDark;
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={place ? `Paso ${place}: ${step}` : `${step}, sin número`}
            accessibilityHint={place ? 'Le quita el número' : `Lo pone como paso ${free}`}
            onPressIn={tapFeedback}
            onPress={() => toggle(index)}
          >
            {({ pressed }) => (
              <Surface3D tone={place ? 'amber' : 'dark'} depth={depth.button} radius={radius.field} pressed={pressed} faceStyle={styles.face}>
                <View style={[styles.place, place ? styles.placed : null]}>
                  <Text style={styles.number}>{place || ''}</Text>
                </View>
                <Text style={[styles.step, { color }]}>{step}</Text>
              </Surface3D>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10 },
  help: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textSecondaryOnDark },
  face: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8 },
  place: {
    minWidth: 30,
    minHeight: 30,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.textSecondaryOnDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placed: { borderColor: colors.appBackground, backgroundColor: colors.appBackground },
  number: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 20, color: colors.textOnDark },
  step: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 21 },
});
