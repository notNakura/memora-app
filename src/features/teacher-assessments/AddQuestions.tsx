// Cards of the deck that are not in the assessment yet, to add them as questions (31, RF-40).
import { useState } from 'react';
import { FlatList, Modal, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import type { AvailableCard } from '../../services/api/teacherAssessments';
import { colors, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { EmptyState, LoadGate, useLoad } from '../teacher/parts';
import { plural } from '../teacher/texts';
import { MAX_QUESTIONS } from './form';
import type { Review } from './useReview';

type Props = {
  load: () => Promise<AvailableCard[]>;
  /** Cards of its questions: they can change while this is open. */
  inUse: number[];
  review: Review;
  onAdded: () => void;
  onClose: () => void;
};

export function AddQuestions({ load, inUse, review, onAdded, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const { state, reload } = useLoad(load);
  const [marked, setChosen] = useState<number[]>([]);
  const cards = state.status === 'ready' ? state.data.filter((card) => !inUse.includes(card.cardId)) : [];
  // Loaded again after a failure, some may no longer be there.
  const chosen = marked.filter((id) => cards.some((card) => card.cardId === id));
  const room = MAX_QUESTIONS - inUse.length;
  const toggle = (cardId: number) => setChosen((ids) => (ids.includes(cardId) ? ids.filter((id) => id !== cardId) : [...ids, cardId]));
  const add = async () => {
    if (await review.add(chosen)) onAdded();
    else void reload();
  };
  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          <View style={[styles.column, styles.header]}>
            <ScreenHeader title="Agregar preguntas" onBack={onClose} fontSize={28} />
          </View>
          {cards.length > 0 ? (
            <>
              <FlatList
                data={cards}
                extraData={chosen}
                keyExtractor={(card) => String(card.cardId)}
                renderItem={({ item }) => (
                  <OptionRow
                    kind="checkbox"
                    title={item.front}
                    description={item.back}
                    selected={chosen.includes(item.cardId)}
                    onPress={() => toggle(item.cardId)}
                  />
                )}
                style={styles.list}
                contentContainerStyle={[styles.column, styles.content]}
              />
              <View style={[styles.column, styles.footer]}>
                {review.message?.tone === 'error' ? <Notice tone="error" message={review.message.text} /> : null}
                {chosen.length > room ? <Notice tone="error" message={`Una evaluación puede tener hasta ${MAX_QUESTIONS} preguntas.`} /> : null}
                <Button3D
                  label={review.busy ? 'Agregando…' : chosen.length > 0 ? `Agregar ${plural(chosen.length, 'pregunta', 'preguntas')}` : 'Elige las tarjetas'}
                  tone="amber"
                  disabled={review.busy || chosen.length === 0 || chosen.length > room}
                  onPress={() => void add()}
                />
              </View>
            </>
          ) : (
            <View style={[styles.column, styles.content]}>
              <LoadGate state={state} onRetry={reload}>
                {() => <EmptyState title="No quedan tarjetas" message="Todas las tarjetas del mazo que pueden ser preguntas ya están en la evaluación." />}
              </LoadGate>
            </View>
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  column: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingHorizontal: spacing.screenX },
  header: { paddingVertical: 20 },
  list: { flex: 1 },
  content: { paddingBottom: 20, gap: 10 },
  footer: { paddingVertical: 12, gap: 12 },
});
