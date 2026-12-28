import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { depth, radius, sizes, typography } from '../theme';
import { tapFeedback } from './feedback';
import { Surface3D, surfaceTones, type SurfaceTone } from './Surface3D';

type Props = {
  label: string;
  onPress?: () => void;
  /** primary: 56 px, full width. secondary: 44 px. */
  size?: 'primary' | 'secondary';
  tone?: SurfaceTone;
  disabled?: boolean;
  /** Screen-reader name when the visible label is not enough ("Eliminar el borrador Resumen"). */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Decorative, before the label. */
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function Button3D({
  label,
  onPress,
  size = 'primary',
  tone = 'white',
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  icon,
  style,
}: Props) {
  const height = size === 'primary' ? sizes.buttonPrimary : sizes.buttonSecondary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={tapFeedback}
      onPress={onPress}
      style={[size === 'primary' && styles.fullWidth, disabled && styles.disabled, style]}
    >
      {({ pressed }) => (
        <Surface3D
          tone={tone}
          depth={depth.button}
          radius={radius.pill}
          pressed={pressed}
          faceStyle={[styles.face, { minHeight: height, paddingHorizontal: size === 'primary' ? 24 : 20 }]}
        >
          {icon}
          <Text
            style={[typography.button, styles.label, { color: surfaceTones[tone].text }, size === 'secondary' && styles.small]}
          >
            {label.toUpperCase()}
          </Text>
        </Surface3D>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fullWidth: { alignSelf: 'stretch' },
  // minHeight, not height: a long label takes two lines when the phone's letter is large (WCAG 1.4.4).
  face: { paddingVertical: 4, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', flexGrow: 0 },
  label: { flexShrink: 1, textAlign: 'center' },
  small: { fontSize: 15 },
  disabled: { opacity: 0.5 },
});
