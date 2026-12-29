// Floating navigation bar: dark blue at 86 % opacity (docs/00_sistema_de_diseno.md). Students use the default
// tabs; the teacher and administrator shells pass their own (docs/08_navegacion.md, Barras de navegación).
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, spacing } from '../theme';
import { tapFeedback } from './feedback';
import { AssessIcon, DecksIcon, ProfileIcon, TodayIcon } from './icons';

export type NavItem = {
  key: string;
  label: string;
  Icon: ComponentType<{ color: string; size?: number }>;
  /** How many things are pending there; none with 0. */
  pending?: number;
};

export const studentNavItems: NavItem[] = [
  { key: 'today', label: 'Hoy', Icon: TodayIcon },
  { key: 'decks', label: 'Mazos', Icon: DecksIcon },
  { key: 'assess', label: 'Evaluar', Icon: AssessIcon },
  { key: 'profile', label: 'Perfil', Icon: ProfileIcon },
];

/** Letter of the labels, and how wide one of them is at most for each point of it. */
const LABEL_SIZE = 11;
const LETTER_WIDTH = 0.6;
/** Of each tab in one row, also when there are only two. */
const TAB_MAX_WIDTH = 96;
/** What the bar leaves at its sides when the labels need the width: in a narrow phone, or in two rows. */
const TIGHT_INSET = 8;
const BORDER = 1;

const longestWord = (labels: string[]) =>
  Math.max(...labels.flatMap((l) => l.split(' ')).map((w) => w.length)) * LETTER_WIDTH * LABEL_SIZE;

/** Margin at the sides of the bar in one row: the usual one, unless a word ("Moderación", at 360 px) would be cut. */
export const sideInset = (labels: string[], width: number) =>
  longestWord(labels) > Math.min(TAB_MAX_WIDTH, (width - 2 * (spacing.screenX + BORDER)) / labels.length) ? TIGHT_INSET : spacing.screenX;

/**
 * With a large letter the longest word ("académica", "Moderación") no longer fits in one row: the tabs take two, and the
 * letter grows up to what a third (or a half) of the screen allows. Null: one row, as usual.
 */
export function largeLayout(labels: string[], width: number, fontScale: number): { columns: number; maxScale: number } | null {
  const word = longestWord(labels);
  const tab = Math.min(TAB_MAX_WIDTH, (width - 2 * spacing.screenX) / labels.length);
  if (fontScale <= 1 || word * fontScale <= tab) return null;
  const columns = Math.ceil(labels.length / 2);
  return { columns, maxScale: Math.max(1, (width - 2 * (TIGHT_INSET + BORDER)) / columns / word) };
}

type Props = {
  activeKey: string;
  onSelect: (key: string) => void;
  items?: NavItem[];
  /** Name of the bar for screen readers (design 24: "Navegación docente"). */
  accessibilityLabel?: string;
};

export function BottomNav({
  activeKey,
  onSelect,
  items = studentNavItems,
  accessibilityLabel = 'Navegación principal',
}: Props) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const labels = items.map((i) => i.label);
  const large = largeLayout(labels, width, fontScale);
  const side = sideInset(labels, width);
  const bar = (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.bar, large ? styles.barLarge : { bottom: spacing.block + insets.bottom, left: side, right: side }]}
    >
      {items.map(({ key, label, Icon, pending = 0 }) => {
        const active = key === activeKey;
        const color = active ? colors.textOnDark : colors.textSecondaryOnDark;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={pending ? `${label}, ${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}` : label}
            accessibilityState={{ selected: active }}
            onPressIn={tapFeedback}
            onPress={() => onSelect(key)}
            style={[styles.item, large && { flexBasis: `${Math.floor(100 / large.columns)}%`, flexGrow: 0, maxWidth: '100%' }]}
          >
            <View>
              <Icon color={color} />
              {pending ? (
                <View aria-hidden testID="nav-badge" style={[styles.badge, large && styles.badgeLarge]}>
                  <Text maxFontSizeMultiplier={1.4} style={styles.badgeText}>
                    {pending > 9 ? '9+' : pending}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              maxFontSizeMultiplier={large?.maxScale}
              style={[styles.label, { color, fontFamily: active ? fonts.bodySemi : fonts.bodyMedium }]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  // Two rows would cover what is behind: the bar takes its own place under the screen instead of floating.
  return large ? <View style={[styles.under, { paddingBottom: TIGHT_INSET + insets.bottom }]}>{bar}</View> : bar;
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    // minHeight, not height: labels grow with the phone's font size (WCAG 1.4.4).
    minHeight: 68,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(14,20,48,0.86)',
    borderWidth: BORDER,
    borderColor: 'rgba(255,255,255,0.16)',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  barLarge: {
    position: 'relative',
    left: 0,
    right: 0,
    flexWrap: 'wrap',
    justifyContent: 'center',
    rowGap: 8,
    borderRadius: radius.card,
  },
  under: { paddingTop: TIGHT_INSET, paddingHorizontal: TIGHT_INSET, backgroundColor: colors.appBackground },
  item: { flex: 1, maxWidth: TAB_MAX_WIDTH, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  // Held by its lower left corner: with a large letter it grows away from the icon.
  badge: { position: 'absolute', bottom: 12, left: 13, minWidth: 18, paddingHorizontal: 4, alignItems: 'center', borderRadius: radius.pill, backgroundColor: colors.amber },
  // In two rows, above there is the label of another tab: the number goes next to the icon.
  badgeLarge: { bottom: -1, left: 25 },
  badgeText: { fontFamily: fonts.bodySemi, fontSize: 12, lineHeight: 17, color: colors.textOnLight },
  label: { fontSize: LABEL_SIZE, textAlign: 'center' },
});
