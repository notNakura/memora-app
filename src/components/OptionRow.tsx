// Tappable option row with title, a line explaining the consequence and a round indicator.
// Replaces loose checkboxes/radios (docs/00_sistema_de_diseno.md, Opciones marcables).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, depth, fonts, radius } from '../theme';
import { tapFeedback } from './feedback';
import { Surface3D } from './Surface3D';

type Props = {
  title: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** radio: one of many. checkbox: independent toggle confirmed later with a button. */
  kind?: 'radio' | 'checkbox';
  /** light: inside a white card. */
  tone?: 'dark' | 'light';
};

export function OptionRow({ title, description, selected, onPress, disabled, kind = 'radio', tone = 'dark' }: Props) {
  const isLight = tone === 'light';
  const text = selected || isLight ? colors.textOnLight : colors.textOnDark;
  return (
    <Pressable
      accessibilityRole={kind}
      accessibilityState={{ checked: selected }}
      disabled={disabled}
      accessibilityLabel={description ? `${title}. ${description}` : title}
      onPressIn={tapFeedback}
      onPress={onPress}
      style={disabled && styles.disabled}
    >
      {({ pressed }) => (
        <Surface3D
          tone={isLight ? (selected ? 'mint' : 'paper') : selected ? 'amber' : 'dark'}
          depth={depth.button}
          radius={radius.field}
          pressed={pressed}
          faceStyle={[styles.face, isLight && selected && styles.chosen]}
        >
          <View style={[styles.indicator, selected && styles.indicatorOn]}>
            {selected && <View testID="option-indicator-dot" style={styles.dot} />}
          </View>
          <View style={styles.texts}>
            <Text style={[styles.title, { color: text }]}>{title}</Text>
            {description ? (
              <Text
                style={[
                  styles.description,
                  { color: selected || isLight ? colors.textOnLight : colors.textSecondaryOnDark },
                ]}
              >
                {description}
              </Text>
            ) : null}
          </View>
        </Surface3D>
      )}
    </Pressable>
  );
}

const INDICATOR = 20;

const styles = StyleSheet.create({
  disabled: { opacity: 0.5 },
  face: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  chosen: { borderWidth: 2, borderColor: colors.textOnLight },
  indicator: {
    width: INDICATOR,
    height: INDICATOR,
    borderRadius: INDICATOR / 2,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorOn: { borderWidth: 2, borderColor: colors.textOnLight },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.textOnLight },
  texts: { flex: 1 },
  title: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 20 },
  description: { fontFamily: fonts.body, fontSize: 13, lineHeight: 16 },
});
