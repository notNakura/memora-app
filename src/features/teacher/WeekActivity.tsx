// Reviews of the last 7 days of a student (28): each day with its name and its number. With a large letter seven columns
// do not fit, so each day takes a row.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { StudentPerformance } from '../../services/api/teacher';
import { colors, fonts } from '../../theme';
import { teacherStyles as t } from './parts';
import { plural } from './texts';

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const LONG_WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const BAR_HEIGHT = 40;

/** 'YYYY-MM-DD' is a day of the server's calendar, without a time zone. */
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export function WeekActivity({ days }: { days: StudentPerformance['activity'] }) {
  const isLarge = useWindowDimensions().fontScale > 1.3;
  const most = Math.max(1, ...days.map((d) => d.reviews));
  const total = days.reduce((n, d) => n + d.reviews, 0);
  // The server ends them today.
  const last = days.length - 1;
  const spoken = days.map((d, i) => `${i === last ? 'hoy' : LONG_WEEKDAYS[weekday(d.day)]}, ${d.reviews}`).join('; ');
  return (
    <View accessible accessibilityLabel={`Actividad de los últimos 7 días: ${plural(total, 'repaso', 'repasos')}. ${spoken}`} style={styles.box}>
      <Text style={t.onDarkSecondary}>{`Repasos de los últimos 7 días: ${total}`}</Text>
      <View style={isLarge ? styles.rows : styles.columns}>
        {days.map(({ day, reviews }, i) => {
          const name = i === last ? 'hoy' : WEEKDAYS[weekday(day)];
          const share = reviews / most;
          return isLarge ? (
            <View key={day} style={t.row}>
              <Text style={[t.onDarkSecondary, t.grow]}>{name}</Text>
              <Text style={styles.count}>{reviews}</Text>
            </View>
          ) : (
            <View key={day} style={styles.column}>
              <Text style={styles.count}>{reviews}</Text>
              <View testID={`activity-${day}`} style={[styles.bar, { height: reviews === 0 ? 0 : Math.max(3, BAR_HEIGHT * share) }]} />
              <Text style={[t.onDarkSecondary, styles.day]}>{name}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  rows: { gap: 4 },
  columns: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  column: { flex: 1, alignItems: 'center', gap: 4 },
  bar: { alignSelf: 'stretch', borderRadius: 4, backgroundColor: colors.teal },
  day: { alignSelf: 'stretch', textAlign: 'center', borderTopWidth: 2, borderTopColor: colors.surfaceEdge, paddingTop: 2 },
  count: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
});
