// Pantalla 17 · Mazos (RF-05, RF-22, RF-25, CU-06, CU-21), for the student and the teacher: decks assigned to
// their sections and their own ones. Visual reference: design/pantallas_png/17_Mazos.png
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { EnterIcon, ShieldCheckIcon } from '../../components/icons';
import { TabSwitch } from '../../components/TabSwitch';
import { colors, fonts, radius, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { TAB_BAR_SPACE } from '../shell/ShellPlaceholder';
import { EmptyState, LoadGate, type Loaded } from '../teacher/parts';
import { percentLabel, percentText, plural } from '../teacher/texts';
import type { DeckLists, DeckRole, DeckSummary } from './deckList';

type DeckTab = keyof DeckLists;

const TABS: { key: DeckTab; label: string }[] = [
  { key: 'assigned', label: 'Asignados' },
  { key: 'mine', label: 'Míos' },
];

const EMPTY: Record<DeckTab, Record<DeckRole, { title: string; message: string }>> = {
  assigned: {
    student: {
      title: 'Aún no tienes mazos asignados',
      message: 'Cuando asignen un mazo a una de tus secciones, aparecerá aquí. Si aún no tienes sección, únete con el código que te dieron.',
    },
    teacher: {
      title: 'Tus secciones aún no tienen mazos',
      message: 'Los mazos asignados a tus secciones aparecerán aquí, con los días que faltan para el examen.',
    },
  },
  mine: {
    student: {
      title: 'Aún no tienes mazos propios',
      message: 'Aquí verás los mazos que crees y los que agregues para estudiar.',
    },
    teacher: {
      title: 'Aún no tienes mazos propios',
      message: 'Aquí verás los mazos que crees y los que agregues.',
    },
  },
};

function examText(days: number) {
  if (days === 0) return 'Examen hoy';
  if (days === 1) return 'Examen mañana';
  return `Examen en ${days} días`;
}

type Props = {
  role: DeckRole;
  state: Loaded<DeckLists>;
  onRetry: () => void;
  /** Opens Unirse a una sección (5); only students have it. */
  onJoinSection?: () => void;
};

export function DecksScreen({ role, state, onRetry, onJoinSection }: Props) {
  const [tab, setTab] = useState<DeckTab>('assigned');
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.column}>
          <ScreenHeader title="Mazos" fontSize={32} />
          <TabSwitch accessibilityLabel="Tipo de mazo" tabs={TABS} value={tab} onChange={setTab} />
          <LoadGate state={state} onRetry={onRetry}>
            {(lists) =>
              lists[tab].length === 0 ? (
                <EmptyState {...EMPTY[tab][role]} />
              ) : (
                <View style={styles.list}>
                  {lists[tab].map((deck, index) => (
                    <DeckCard key={deck.deckId} deck={deck} highlighted={index === 0} showMastery={role === 'student'} />
                  ))}
                </View>
              )
            }
          </LoadGate>
          {tab === 'assigned' && onJoinSection ? <JoinSectionRow onPress={onJoinSection} /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** One deck, read as a single sentence by screen readers. The first of the list is the white, highlighted one. */
function DeckCard({ deck, highlighted, showMastery }: { deck: DeckSummary; highlighted: boolean; showMastery: boolean }) {
  const details = [
    deck.subjectName,
    plural(deck.cardCount, 'tarjeta', 'tarjetas'),
    ...(deck.daysToExam === null ? [] : [examText(deck.daysToExam)]),
  ];
  const label = [
    deck.name,
    ...details,
    ...(deck.isEndorsed ? ['Avalado por el profesor'] : []),
    ...(showMastery ? [`Dominio: ${percentLabel(deck.mastery)}`] : []),
  ].join('. ');
  const tone = highlighted ? onLight : onDark;
  return (
    <View accessible accessibilityLabel={label}>
      <Card3D tone={highlighted ? 'white' : 'dark'} contentStyle={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.name, { color: tone.name }]}>{deck.name}</Text>
          {showMastery ? <Text style={[styles.percent, { color: tone.percent }]}>{percentText(deck.mastery)}</Text> : null}
        </View>
        <Text style={[styles.details, { color: tone.details }]}>{details.join(' · ')}</Text>
        {deck.isEndorsed ? (
          <View style={styles.endorsement}>
            <ShieldCheckIcon color={tone.endorsed} size={16} />
            <Text style={[styles.endorsementText, { color: tone.endorsed }]}>Avalado por el profesor</Text>
          </View>
        ) : null}
        {showMastery ? (
          <View style={[styles.track, { backgroundColor: tone.track }]}>
            <View testID="mastery-fill" style={[styles.fill, { width: `${deck.mastery ?? 0}%` }]} />
          </View>
        ) : null}
      </Card3D>
    </View>
  );
}

function JoinSectionRow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Unirme a una sección con código"
      onPressIn={tapFeedback}
      onPress={onPress}
      style={({ pressed }) => [styles.join, pressed && styles.joinPressed]}
    >
      <EnterIcon color={colors.textSecondaryOnDark} />
      <Text style={styles.joinText}>Unirme a una sección con código</Text>
    </Pressable>
  );
}

const onLight = {
  name: colors.textOnLight,
  details: colors.textSecondaryOnLight,
  percent: colors.tealText,
  endorsed: colors.tealText,
  track: '#E3E6F0',
};
const onDark = {
  name: colors.textOnDark,
  details: colors.textSecondaryOnDark,
  percent: colors.textSecondaryOnDark,
  endorsed: colors.mint,
  track: colors.surfaceEdge,
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: TAB_BAR_SPACE, alignItems: 'center' },
  column: { width: '100%', maxWidth: 560, gap: 20 },
  list: { gap: 12 },
  card: { paddingVertical: 18, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, fontFamily: fonts.display, fontSize: 20 },
  percent: { fontFamily: fonts.bodySemi, fontSize: 13 },
  details: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  endorsement: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  endorsementText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.teal },
  // Dashed edge in inputBorder: the mockup's #2E3970 does not reach 3:1 against the background.
  join: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: radius.field,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.inputBorder,
  },
  joinPressed: { backgroundColor: colors.surface },
  joinText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textSecondaryOnDark },
});
