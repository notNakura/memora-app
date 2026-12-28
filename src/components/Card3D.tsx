import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { depth, radius, spacing } from '../theme';
import { tapFeedback } from './feedback';
import { Surface3D, type SurfaceTone } from './Surface3D';

type Props = {
  tone?: SurfaceTone;
  children: ReactNode;
  /** When set, the whole card is one touch target that presses down onto its base. */
  onPress?: () => void;
  /** With `onPress`: it looks dimmed and does not respond. */
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

/** One-color card with a 6 px solid base: white = review, amber = challenge, teal = assessments. */
export function Card3D({ tone = 'white', children, onPress, disabled = false, accessibilityLabel, style, contentStyle }: Props) {
  const face = [{ padding: spacing.cardPadding }, contentStyle];
  if (!onPress) {
    return (
      <Surface3D tone={tone} depth={depth.card} radius={radius.card} style={style} faceStyle={face}>
        {children}
      </Surface3D>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={tapFeedback}
      onPress={onPress}
      style={[disabled && styles.disabled, style]}
    >
      {({ pressed }) => (
        <Surface3D tone={tone} depth={depth.card} radius={radius.card} pressed={pressed} faceStyle={face}>
          {children}
        </Surface3D>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({ disabled: { opacity: 0.5 } });
