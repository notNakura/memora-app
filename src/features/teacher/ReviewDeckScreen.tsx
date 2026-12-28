// Read a student's deck before endorsing it (RF-08, CU-07). There is no mockup: it follows Detalle del mazo (18), with
// the whole deck instead of three cards.
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { ApiError } from '../../services/api/client';
import { colors, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { CardToRead } from './CardToRead';
import { EmptyState, LoadGate, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { plural } from './texts';

type Props = { client: TeacherClient; sectionId: number; deckId: number; onBack: () => void };

const GONE = 'Alguien ya decidió, o su autor lo cambió, lo eliminó o dejó de compartirlo con esta sección.';

const isGone = (err: unknown) => err instanceof ApiError && err.code === 'DECK_NOT_FOUND';

export function ReviewDeckScreen({ client, sectionId, deckId, onBack }: Props) {
  const { state, reload } = useLoad(async () => {
    const found = (await client.pendingEndorsements(sectionId)).find((e) => e.deck.deckId === deckId);
    try {
      return found ? { deck: found.deck, cards: await client.deckCards(deckId) } : null;
    } catch (err) {
      if (isGone(err)) return null;
      throw err;
    }
  });
  const loaded = state.status === 'ready' ? state.data : undefined;
  if (loaded === null) {
    return (
      <TeacherFrame title="Revisar mazo" onBack={onBack}>
        <EmptyState title="Este mazo ya no espera tu aval" message={GONE} />
        <Button3D label="Volver a la lista" size="secondary" tone="dark" onPress={onBack} />
      </TeacherFrame>
    );
  }
  if (!loaded) {
    return (
      <TeacherFrame title="Revisar mazo" onBack={onBack}>
        <LoadGate state={state} onRetry={reload}>
          {() => null}
        </LoadGate>
      </TeacherFrame>
    );
  }
  const { deck, cards } = loaded;

  const details = [`Por ${deck.authorName ?? 'una persona que no muestra su nombre'}`, deck.subject.name, plural(cards.length, 'tarjeta', 'tarjetas')];
  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={cards}
        keyExtractor={(card) => String(card.cardId)}
        renderItem={({ item, index }) => (
          <View style={styles.item}>
            <CardToRead card={item} position={index + 1} total={cards.length} />
          </View>
        )}
        ListHeaderComponent={
          <View style={[styles.item, styles.header]}>
            <ScreenHeader title={deck.name} onBack={onBack} fontSize={28} />
            <Text style={t.onDarkSecondary}>{details.join(' · ')}</Text>
            {deck.description ? <Text style={t.onDark}>{deck.description}</Text> : null}
          </View>
        }
        ListEmptyComponent={<Text style={[styles.item, t.onDarkSecondary]}>Este mazo ya no tiene tarjetas.</Text>}
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 20, gap: 12 },
  item: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { gap: 8, marginBottom: 6 },
});
