// Thin progress bar of the review header (screen 09). The numbers next to it are what screen readers get.
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '../theme';

/** `value` goes from 0 to 1. */
export function ProgressBar({ value }: { value: number }) {
  return (
    <View style={styles.track} aria-hidden>
      <View style={[styles.fill, { width: `${Math.min(1, Math.max(0, value)) * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flex: 1, height: 8, borderRadius: radius.pill, backgroundColor: colors.surface },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.white },
});
