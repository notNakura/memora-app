// The cards of Progreso (15) as points. Each state has its own shape, not only its color: check, full, half and empty.
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { type CardCounts, dotsOf } from './progressData';

export type CardState = keyof CardCounts;
export const CARD_STATES: { key: CardState; label: string }[] = [
  { key: 'mastered', label: 'Dominadas' },
  { key: 'review', label: 'En repaso' },
  { key: 'learning', label: 'Aprendiendo' },
  { key: 'fresh', label: 'Nuevas' },
];

const PER_ROW = 15;

export function StateDot({ state, size = '100%' }: { state: CardState; size?: number | '100%' }) {
  return (
    <Svg width={size} height={size} viewBox="-1 -1 18 18">
      {state === 'mastered' ? (
        <>
          <Circle cx="8" cy="8" r="8" fill={colors.teal} />
          <Path d="M4.6 8.3l2.4 2.4 4.4-4.8" stroke={colors.textOnLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      ) : null}
      {state === 'review' ? <Circle cx="8" cy="8" r="8" fill="#D6DAEA" /> : null}
      {state === 'learning' ? (
        <>
          <Circle cx="8" cy="8" r="7" fill="none" stroke={colors.amber} strokeWidth={2} />
          <Path d="M8 1a7 7 0 0 0 0 14z" fill={colors.amber} />
        </>
      ) : null}
      {state === 'fresh' ? <Circle cx="8" cy="8" r="7" fill="none" stroke="#8A93B4" strokeWidth={2} /> : null}
    </Svg>
  );
}

/** Hidden from screen readers: the legend below says the same with numbers. */
export function StateDots({ counts }: { counts: CardCounts }) {
  const total = CARD_STATES.reduce((n, { key }) => n + counts[key], 0);
  const perState = dotsOf(CARD_STATES.map(({ key }) => counts[key]));
  const dots = CARD_STATES.flatMap(({ key }, i) => Array.from({ length: perState[i] }, () => key));
  const rows = Array.from({ length: Math.ceil(dots.length / PER_ROW) }, (_, i) => dots.slice(i * PER_ROW, (i + 1) * PER_ROW));
  return (
    <View aria-hidden style={styles.dots}>
      {rows.map((row, i) => (
        <View key={i} style={styles.row}>
          {Array.from({ length: PER_ROW }, (_, j) => (
            <View key={j} style={styles.dot}>
              {row[j] ? <StateDot state={row[j]} /> : null}
            </View>
          ))}
        </View>
      ))}
      {total > dots.length ? <Text style={styles.scale}>{`Los ${dots.length} puntos muestran la proporción de tus ${total} tarjetas.`}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  dot: { flex: 1, aspectRatio: 1 },
  scale: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
});
