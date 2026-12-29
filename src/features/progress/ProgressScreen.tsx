// Pantalla 15 · Progreso (CU-15, RF-22). Visual reference: design/pantallas_png/15_Progreso.png
import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { LockIcon, ShieldCheckIcon, StopwatchIcon, TodayIcon } from '../../components/icons';
import { Memo } from '../../components/Memo';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { MASTERY_HELP } from '../decks/masteryText';
import { streakText } from '../profile/preferences';
import { plural } from '../review/reviewTexts';
import { LoadGate, type Loaded, TeacherFrame } from '../teacher/parts';
import { CARD_STATES, StateDot, StateDots } from './StateDots';
import type { Badges, Goal, ProgressData } from './progressData';
import { cardsText, emptyTexts, goalTexts, masteredUnitsText } from './progressTexts';

type Props = {
  state: Loaded<ProgressData>;
  onRetry: () => void;
  onBack: () => void;
  onReview: () => void;
  onOpenDecks: () => void;
};

export function ProgressScreen({ state, onRetry, onBack, onReview, onOpenDecks }: Props) {
  const institution = state.status === 'ready' ? state.data.institution : null;
  return (
    <TeacherFrame title="Tu progreso" subtitle={institution ? `Tus tarjetas en ${institution.name}` : undefined} onBack={onBack}>
      <LoadGate state={state} onRetry={onRetry}>
        {(data) => {
          const empty = emptyTexts(data);
          return (
            <>
              {empty ? (
                <Card3D tone="mint" contentStyle={styles.empty}>
                  <Memo pose="hello" size={96} />
                  <Text accessibilityRole="header" style={styles.emptyTitle}>
                    {empty.title}
                  </Text>
                  <Text style={styles.emptyText}>{empty.text}</Text>
                  {empty.action === 'decks' ? <Button3D label="Ir a Mazos" size="secondary" tone="ink" onPress={onOpenDecks} /> : null}
                  {empty.action === 'review' ? <Button3D label="Empezar a repasar" size="secondary" tone="ink" onPress={onReview} /> : null}
                </Card3D>
              ) : (
                <Mastery percent={data.mastery!} reviewed={data.reviewedThisWeek} />
              )}
              {data.total > 0 ? <Memory data={data} /> : null}
              {data.goal ? <NextGoal goal={data.goal} /> : null}
              <Account data={data} />
            </>
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

function Mastery({ percent, reviewed }: { percent: number; reviewed: number }) {
  // With a large letter the numbers need the whole width.
  const showMemo = useWindowDimensions().fontScale <= 1.3;
  return (
    <Card3D tone="mint" contentStyle={styles.mastery}>
      <View accessible accessibilityLabel={`Dominio general: ${percent} % de tus tarjetas dominadas`} style={styles.masteryTexts}>
        <Text style={styles.masteryLabel}>Dominio general</Text>
        <Text style={styles.percent}>{`${percent} %`}</Text>
      </View>
      <Text style={[styles.masteryHelp, showMemo && styles.besideMemo]}>{MASTERY_HELP}</Text>
      {reviewed > 0 ? (
        <View style={styles.chip}>
          <Text style={styles.chipText}>{`${plural(reviewed, 'repasada', 'repasadas')} esta semana`}</Text>
        </View>
      ) : null}
      {showMemo ? <Memo pose={percent > 0 ? 'celebrating' : 'hello'} size={150} style={styles.memo} /> : null}
    </Card3D>
  );
}

function Memory({ data: { counts, total, masteredUnits } }: { data: ProgressData }) {
  return (
    <Card3D tone="dark" contentStyle={styles.memory}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={typography.heading}>
          Tu memoria
        </Text>
        <Text style={styles.small}>{cardsText(total)}</Text>
      </View>
      <StateDots counts={counts} />
      <View style={styles.legend}>
        {CARD_STATES.map(({ key, label }) => (
          <View key={key} accessible accessibilityLabel={`${label}: ${cardsText(counts[key])}`} style={styles.legendItem}>
            <StateDot state={key} size={14} />
            <Text style={styles.legendText}>{`${label} ${counts[key]}`}</Text>
          </View>
        ))}
      </View>
      {masteredUnits.length ? <Text style={styles.legendText}>{masteredUnitsText(masteredUnits)}</Text> : null}
    </Card3D>
  );
}

function NextGoal({ goal }: { goal: Goal }) {
  const { title, count, detail } = goalTexts(goal);
  return (
    <Card3D tone="amber">
      <View accessible accessibilityLabel={`Próximo logro: ${title}. ${goal.current} de ${goal.target}. ${detail}`} style={styles.goal}>
        <View style={styles.row}>
          <Text style={styles.goalLabel}>Próximo logro</Text>
          <Text style={styles.goalCount}>{count}</Text>
        </View>
        <Text style={styles.goalTitle}>{title}</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${(100 * goal.current) / goal.target}%` }]} />
        </View>
        <Text style={styles.goalDetail}>{detail}</Text>
      </View>
    </Card3D>
  );
}

/** Streak and badges: one per person, whatever the active institution is. */
function Account({ data: { streak, bestStreak, badges } }: { data: ProgressData }) {
  const { title, detail } = streakText(streak);
  return (
    <View style={styles.account}>
      <View style={styles.accountTitles}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Racha e insignias
        </Text>
        <Text style={typography.secondary}>Son de toda tu cuenta: cuentan los repasos de todas tus instituciones.</Text>
      </View>
      <Card3D tone="dark" contentStyle={styles.streak}>
        <TodayIcon color={colors.amber} size={28} />
        <View style={styles.streakTexts}>
          <Text style={typography.heading}>{title}</Text>
          <Text style={styles.legendText}>{detail}</Text>
          {bestStreak > 0 ? <Text style={styles.legendText}>{`Tu mejor racha: ${plural(bestStreak, 'día', 'días')}`}</Text> : null}
        </View>
      </Card3D>
      <BadgeRow badges={badges} />
    </View>
  );
}

function BadgeRow({ badges }: { badges: Badges }) {
  // Wider with a larger system letter, so words are not cut in the middle.
  const flexBasis = 96 * Math.min(1.8, Math.max(1, useWindowDimensions().fontScale));
  const ink = colors.textOnLight;
  const items: { name: string; earned: boolean; color: string; icon: ReactNode }[] = [
    { name: 'Primer reto superado', earned: badges.firstChallenge, color: colors.teal, icon: <StopwatchIcon color={ink} size={28} /> },
    { name: 'Siete días seguidos', earned: badges.sevenDays, color: colors.amber, icon: <TodayIcon color={ink} size={28} /> },
    { name: 'Unidad dominada', earned: badges.unitMastered, color: colors.teal, icon: <ShieldCheckIcon color={ink} size={28} /> },
  ];
  return (
    <View style={styles.badges}>
      {items.map(({ name, earned, color, icon }) => {
        const status = earned ? 'Lograda' : 'Pendiente';
        return (
          <View key={name} accessible accessibilityLabel={`Insignia ${name}: ${status.toLowerCase()}`} style={[styles.badge, { flexBasis }]}>
            <View style={[styles.medal, earned ? { backgroundColor: color, borderColor: colors.white, borderWidth: 3 } : styles.pending]}>
              {earned ? icon : <LockIcon color={colors.textSecondaryOnDark} />}
            </View>
            <Text style={styles.badgeName}>{name}</Text>
            <Text style={[styles.badgeStatus, earned && { color: colors.white }]}>{status}</Text>
          </View>
        );
      })}
    </View>
  );
}

// Tones of the design that are not tokens.
const TEXT_ON_MINT = '#1F4A40';
const TEXT_ON_AMBER = '#3A2A08';
const AMBER_TRACK = '#D99428';
const SOFT_TEXT = '#D6DAEA';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12 },
  small: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
  empty: { gap: 8, alignItems: 'flex-start' },
  emptyTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.textOnLight },
  emptyText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: TEXT_ON_MINT, marginBottom: 6 },
  mastery: { minHeight: 180, overflow: 'hidden', gap: 12 },
  masteryTexts: { gap: 4 },
  besideMemo: { maxWidth: '62%' },
  masteryHelp: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: TEXT_ON_MINT },
  masteryLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: TEXT_ON_MINT },
  percent: { fontFamily: fonts.display, fontSize: 60, lineHeight: 64, color: colors.textOnLight },
  chip: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: 2,
    borderColor: colors.textOnLight,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    transform: [{ rotate: '-3deg' }],
    zIndex: 1,
  },
  chipText: { fontFamily: fonts.displaySemi, fontSize: 15, color: colors.textOnLight },
  memo: { position: 'absolute', right: -14, bottom: -14 },
  memory: { padding: 20, gap: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: SOFT_TEXT },
  goal: { gap: 8 },
  goalLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: TEXT_ON_AMBER },
  goalCount: { fontFamily: fonts.display, fontSize: 18, color: colors.textOnLight },
  goalTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.textOnLight },
  goalDetail: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: TEXT_ON_AMBER },
  track: { height: 12, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: AMBER_TRACK },
  fill: { height: 12, borderRadius: radius.pill, backgroundColor: colors.textOnLight },
  account: { gap: 16 },
  accountTitles: { gap: 4 },
  sectionTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.textOnDark },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 20 },
  streakTexts: { flex: 1, gap: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: spacing.block - 16 },
  badge: { flexGrow: 1, flexShrink: 0, alignItems: 'center', gap: 4 },
  medal: { width: 64, height: 64, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pending: { borderWidth: 2, borderStyle: 'dashed', borderColor: '#8A93B4' },
  badgeName: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16, maxWidth: 110, textAlign: 'center', color: SOFT_TEXT },
  badgeStatus: { fontFamily: fonts.bodySemi, fontSize: 12, textAlign: 'center', color: colors.textSecondaryOnDark },
});
