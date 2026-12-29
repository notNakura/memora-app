// Institución tab of Mazos (17): search, results and next pages (RF-07, RF-29, CU-21).
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import type { CatalogDeck } from '../../services/api/decks';
import { colors } from '../../theme';
import { EmptyState } from '../teacher/parts';
import { DeckCard } from './DeckCard';
import { useCatalog, type LoadCatalog } from './useCatalog';

/** The catalog has no progress nor exam date: the person may not be studying the deck. */
const toCard = ({ subject, ...deck }: CatalogDeck) => ({
  ...deck,
  subjectName: subject.name,
  daysToExam: null,
  mastery: null,
  inReview: 0,
  learning: 0,
  lockedUnits: [],
});

export function InstitutionTab({ load, onOpenDeck }: { load: LoadCatalog; onOpenDeck: (deckId: number) => void }) {
  const { decks, nextBefore, loading, error, text, setText, q, loadNext } = useCatalog(load);
  return (
    <View style={styles.column}>
      <TextField
        label="Buscar mazos"
        placeholder="Nombre, materia o autor"
        value={text}
        onChangeText={setText}
        maxLength={100}
        autoCorrect={false}
        returnKeyType="search"
      />
      {decks.length > 0 ? (
        <View style={styles.list}>
          {decks.map((deck, index) => (
            <DeckCard
              key={deck.deckId}
              deck={toCard(deck)}
              highlighted={index === 0}
              showMastery={false}
              onPress={() => onOpenDeck(deck.deckId)}
            />
          ))}
        </View>
      ) : null}
      {loading ? <ActivityIndicator color={colors.amber} accessibilityLabel="Cargando" style={styles.loading} /> : null}
      {error ? (
        <>
          <Notice tone="error" message={error} />
          <Button3D label="Reintentar" size="secondary" tone="dark" onPress={loadNext} />
        </>
      ) : null}
      {!loading && !error && nextBefore !== null ? (
        <Button3D label="Cargar más mazos" size="secondary" tone="dark" onPress={loadNext} />
      ) : null}
      {!loading && !error && nextBefore === null && decks.length === 0 ? (
        q ? (
          <EmptyState title="No encontramos mazos" message={`Ningún mazo coincide con «${q}». Prueba con otra palabra o con el nombre de la materia.`} />
        ) : (
          <EmptyState
            title="Tu institución aún no tiene mazos"
            message="Aquí aparecerán los mazos que otras personas compartan contigo o con toda la institución."
          />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: 16 },
  list: { gap: 12 },
  loading: { marginVertical: 24 },
});
