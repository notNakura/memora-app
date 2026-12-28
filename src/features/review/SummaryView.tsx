// End of the review: what was done today and what comes next. Also the message when nothing is due.
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Memo } from '../../components/Memo';
import { colors, fonts, radius, typography } from '../../theme';
import { plural, tomorrowText } from './reviewTexts';
import type { DaySummary } from './sessionData';

type Props = { summary: DaySummary; finished: boolean; onExit: () => void };

export function SummaryView({ summary, finished, onExit }: Props) {
  const { reviewed, fresh, failed, tomorrow } = summary;
  return (
    <View style={styles.box}>
      <View style={styles.center}>
        <View style={styles.memo}>
          <Memo pose={finished ? 'celebrating' : 'resting'} size={150} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {finished ? '¡Repaso de hoy completo!' : 'No tienes tarjetas por repasar'}
        </Text>
        <Text style={styles.next}>
          {finished || reviewed > 0 || tomorrow > 0
            ? tomorrowText(tomorrow)
            : 'Aquí aparecerán las tarjetas de los mazos que agregues o que te asignen.'}
        </Text>
        {reviewed > 0 ? (
          <View style={styles.stats}>
            <Stat value={reviewed} label={reviewed === 1 ? 'repasada' : 'repasadas'} />
            <Stat value={fresh} label={fresh === 1 ? 'nueva' : 'nuevas'} />
            <Stat value={failed} label="con Otra vez" />
          </View>
        ) : null}
      </View>
      <Button3D label={finished ? 'Listo' : 'Volver'} onPress={onExit} />
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View accessible accessibilityLabel={`${plural(value, 'tarjeta', 'tarjetas')} ${label}`} style={styles.stat}>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, gap: 24 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  memo: {
    width: 190,
    height: 190,
    borderRadius: 95,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  title: { ...typography.title, textAlign: 'center' },
  next: { ...typography.body, lineHeight: 24, textAlign: 'center', color: colors.textSecondaryOnDark },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignSelf: 'stretch', marginTop: 8 },
  stat: { flexGrow: 1, flexBasis: 96, padding: 14, gap: 2, alignItems: 'center', borderRadius: radius.field, backgroundColor: colors.surface },
  value: { fontFamily: fonts.displaySemi, fontSize: 26, color: colors.textOnDark },
  label: { fontFamily: fonts.body, fontSize: 13, textAlign: 'center', color: colors.textSecondaryOnDark },
});
