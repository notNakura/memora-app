import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { base3D, colors, fonts, radius } from '../theme';
import { tapFeedback } from './feedback';

type Tab<K extends string> = { key: K; label: string };

type Props<K extends string> = {
  tabs: Tab<K>[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel: string;
};

/** From this letter size of the phone, three tabs no longer fit side by side in 390 px. */
const LARGE_LETTER = 1.3;

/** Pill switch; the active tab is a white face on a 3 px base. */
export function TabSwitch<K extends string>({ tabs, value, onChange, accessibilityLabel }: Props<K>) {
  const isLarge = useWindowDimensions().fontScale > LARGE_LETTER;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={[styles.track, isLarge && styles.trackLarge]}>
      {tabs.map((tab) => {
        const active = tab.key === value;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPressIn={tapFeedback}
            onPress={() => onChange(tab.key)}
            style={[styles.tab, isLarge && styles.tabLarge]}
          >
            {active && (
              <>
                <View style={styles.activeBase} />
                <View style={styles.activeFace} />
              </>
            )}
            <Text style={[styles.label, { color: active ? colors.textOnLight : colors.textSecondaryOnDark }]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    gap: 6,
    padding: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  // minHeight, not height: labels grow with the phone's font size (WCAG 1.4.4).
  tab: { flex: 1, minHeight: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  // As wide as its label, on another line when it does not fit.
  trackLarge: { flexWrap: 'wrap', borderRadius: radius.card },
  tabLarge: { flexBasis: 'auto', paddingHorizontal: 12 },
  // White face on a solid 3 px base, like the other 3D surfaces.
  activeBase: { ...StyleSheet.absoluteFill, top: 3, bottom: -3, borderRadius: radius.pill, backgroundColor: base3D.white },
  activeFace: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, backgroundColor: colors.white },
  label: { fontFamily: fonts.displaySemi, fontSize: 15, textAlign: 'center' },
});
