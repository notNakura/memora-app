// End of the review: what was done today and what comes next. Also the message when nothing is due.
import type { ReactNode } from 'react';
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
    <SessionEnd
      finished={finished}
      title={finished ? '¡Repaso de hoy completo!' : 'No tienes tarjetas por repasar'}
      text={
        finished || reviewed > 0 || tomorrow > 0
          ? tomorrowText(tomorrow)
          : 'Aquí aparecerán las tarjetas de los mazos que agregues o que te asignen.'
      }
      stats={
        reviewed > 0
          ? [
              { value: reviewed, label: reviewed === 1 ? 'repasada' : 'repasadas' },
              { value: fresh, label: fresh === 1 ? 'nueva' : 'nuevas' },
              { value: failed, label: 'con Otra vez' },
            ]
          : []
      }
    >
      <Button3D label={finished ? 'Listo' : 'Volver'} onPress={onExit} />
    </SessionEnd>
  );
}

type SessionEndProps = {
  finished: boolean;
  title: string;
  text: string;
  stats: { value: number; label: string }[];
  /** The buttons. */
  children: ReactNode;
};

/** How a session ends, also the one of free practice. */
export function SessionEnd({ finished, title, text, stats, children }: SessionEndProps) {
  return (
    <View style={styles.box}>
      <View style={styles.center}>
        <View style={styles.memo}>
          <Memo pose={finished ? 'celebrating' : 'resting'} size={150} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.next}>{text}</Text>
        {stats.length > 0 ? (
          <View style={styles.stats}>
            {stats.map((stat) => (
              <Stat key={stat.label} {...stat} />
            ))}
          </View>
        ) : null}
      </View>
      {children}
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
  // As wide as its words: with large letters the third one goes to the next line.
  stat: { flexGrow: 1, minWidth: 96, padding: 14, gap: 2, alignItems: 'center', borderRadius: radius.field, backgroundColor: colors.surface },
  value: { fontFamily: fonts.displaySemi, fontSize: 26, color: colors.textOnDark },
  label: { fontFamily: fonts.body, fontSize: 13, textAlign: 'center', color: colors.textSecondaryOnDark },
});
