// Before a review that would start new decks, offers their diagnostics (CU-09). One tap goes on without them.
import { type Href, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon } from '../../components/icons';
import { Memo } from '../../components/Memo';
import { skippedDiagnosticsStore } from '../../services/idListStore';
import type { SyncDatabase } from '../../services/sync/database';
import { colors, spacing, typography } from '../../theme';
import { useOpenOnce } from '../decks/routes';
import { type DiagnosticOffer, readReviewOffers } from './diagnostic';
import { OfferCard } from './OfferCard';

type Props = { userId: number; onExit: () => void; /** The review, from its first card. */ children: ReactNode };

export function ReviewStart({ userId, onExit, children }: Props) {
  const db: SyncDatabase = useSQLiteContext();
  const open = useOpenOnce();
  /** Empty: the review goes on, and nothing is offered in the middle of it. */
  const [offers, setOffers] = useState<DiagnosticOffer[] | null>(null);
  // Also when coming back from one of them.
  useFocusEffect(
    useCallback(() => {
      const read = async () => readReviewOffers(db, userId, await skippedDiagnosticsStore.get(userId).catch(() => []), new Date());
      // If they cannot be read, the review starts as always.
      void read()
        .catch(() => [])
        .then((found) => setOffers((shown) => (shown?.length === 0 ? shown : found)));
    }, [db, userId]),
  );

  if (offers?.length === 0) return children;
  const skip = () => {
    void skippedDiagnosticsStore.add(userId, ...(offers ?? []).map((offer) => offer.deckId)).catch(() => undefined);
    setOffers([]);
  };
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <IconButton3D accessibilityLabel="Cerrar repaso" onPress={onExit}>
          <CloseIcon color={colors.textOnDark} />
        </IconButton3D>
      </View>
      {offers ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.texts}>
            <Text accessibilityRole="header" style={styles.title}>
              Antes de empezar, ¿qué ya sabes?
            </Text>
            <Text style={styles.text}>
              {offers.length === 1 ? 'Hoy empiezas un mazo nuevo.' : `Hoy empiezas ${offers.length} mazos nuevos. Responde los que quieras.`}
            </Text>
          </View>
          <View style={styles.cards}>
            <Memo pose="studying" size={96} style={styles.memo} />
            {offers.map(({ deckId, deckName, questions }) => (
              <OfferCard
                key={deckId}
                title={deckName}
                questions={questions}
                spoken={`Responder las preguntas de ${deckName}`}
                onStart={() => open(`/diagnostic/${deckId}` as Href)}
              />
            ))}
          </View>
          <View style={styles.skip}>
            <Text style={styles.text}>También puedes saltarlo: todas las tarjetas empiezan como nuevas.</Text>
            <Button3D label="Empezar el repaso" tone="dark" onPress={skip} />
          </View>
        </ScrollView>
      ) : (
        <ActivityIndicator accessibilityLabel="Preparando tu repaso" color={colors.amber} size="large" style={styles.loading} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.appBackground },
  header: { flexDirection: 'row', paddingHorizontal: spacing.screenX, paddingVertical: 14 },
  loading: { flex: 1 },
  content: { flexGrow: 1, gap: spacing.block, paddingHorizontal: spacing.screenX, paddingTop: 6, paddingBottom: 28 },
  texts: { gap: 8 },
  title: { ...typography.title, fontSize: 32, lineHeight: 37 },
  text: { ...typography.body, lineHeight: 24, color: colors.textSecondaryOnDark },
  cards: { gap: 14 },
  memo: { alignSelf: 'flex-end', marginRight: 12, marginTop: -28, marginBottom: -28, zIndex: 1 },
  skip: { marginTop: 'auto', gap: 12 },
});
