// Pantalla 17 · Mazos (RF-05, RF-07, RF-22, RF-25, RF-29, RF-55, CU-06, CU-21), for the student and the
// teacher: decks assigned to their sections and their own ones, read from the phone, and the ones of the institution,
// which need a connection. Visual reference: design/pantallas_png/17_Mazos.png
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapFeedback } from '../../components/feedback';
import { IconButton3D } from '../../components/IconButton3D';
import { EnterIcon, PlusIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { TabSwitch } from '../../components/TabSwitch';
import { colors, fonts, radius, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { TAB_BAR_SPACE } from '../shell/ShellPlaceholder';
import { EmptyState, LoadGate, type Loaded } from '../teacher/parts';
import { DeckCard } from './DeckCard';
import type { DeckLists, DeckRole } from './deckList';
import { InstitutionTab } from './InstitutionTab';
import type { LoadCatalog } from './useCatalog';

type LocalTab = keyof DeckLists;
type DeckTab = LocalTab | 'institution';

const TABS: { key: DeckTab; label: string }[] = [
  { key: 'assigned', label: 'Asignados' },
  { key: 'mine', label: 'Míos' },
  { key: 'institution', label: 'Institución' },
];

const EMPTY: Record<LocalTab, Record<DeckRole, { title: string; message: string }>> = {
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
      message: 'Toca el botón + para crear uno. Aquí verás también los que agregues para estudiar.',
    },
    teacher: {
      title: 'Aún no tienes mazos propios',
      message: 'Toca el botón + para crear uno. Aquí verás también los que agregues.',
    },
  },
};

type Props = {
  role: DeckRole;
  state: Loaded<DeckLists>;
  onRetry: () => void;
  loadCatalog: LoadCatalog;
  /** Opens Detalle del mazo (18). */
  onOpenDeck: (deckId: number) => void;
  /** Opens Nuevo mazo (19). */
  onNewDeck: () => void;
  /** What was just saved in the form (19), to show it in Míos. */
  saved?: { notice: string; at: string } | null;
  /** Opens Unirse a una sección (5); only students have it. */
  onJoinSection?: () => void;
};

export function DecksScreen({ role, state, onRetry, loadCatalog, onOpenDeck, onNewDeck, saved, onJoinSection }: Props) {
  const [tab, setTab] = useState<DeckTab>('assigned');
  const savedAt = saved?.at;
  useEffect(() => {
    if (savedAt) setTab('mine');
  }, [savedAt]);
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.header}>
            <ScreenHeader title="Mazos" fontSize={32} />
            <IconButton3D accessibilityLabel="Nuevo mazo" tone="amber" onPress={onNewDeck}>
              <PlusIcon color={colors.textOnLight} />
            </IconButton3D>
          </View>
          <TabSwitch accessibilityLabel="Tipo de mazo" tabs={TABS} value={tab} onChange={setTab} />
          {tab === 'mine' && saved ? <Notice message={saved.notice} /> : null}
          {tab === 'institution' ? (
            <InstitutionTab load={loadCatalog} onOpenDeck={onOpenDeck} />
          ) : (
            <LoadGate state={state} onRetry={onRetry}>
              {(lists) =>
                lists[tab].length === 0 ? (
                  <EmptyState {...EMPTY[tab][role]} />
                ) : (
                  <View style={styles.list}>
                    {lists[tab].map((deck, index) => (
                      <DeckCard
                        key={deck.deckId}
                        deck={deck}
                        highlighted={index === 0}
                        showMastery={role === 'student'}
                        onPress={() => onOpenDeck(deck.deckId)}
                      />
                    ))}
                  </View>
                )
              }
            </LoadGate>
          )}
          {tab === 'assigned' && onJoinSection ? <JoinSectionRow onPress={onJoinSection} /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: TAB_BAR_SPACE, alignItems: 'center' },
  column: { width: '100%', maxWidth: 560, gap: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  list: { gap: 12 },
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
