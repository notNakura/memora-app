// Mazos por avalar (RF-08, CU-07): decks of students waiting for the teacher of one section, opened with "Revisar" in
// Panel docente (24). There is no mockup: it follows the lists of Mazos (17).
import { StyleSheet, Text, View } from 'react-native';
import type { PendingEndorsement } from '../../services/api/teacher';
import { DeckCard } from '../decks/DeckCard';
import { EmptyState, LoadGate, OUTDATED_ENDORSEMENTS, OutdatedNotice, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';

type Props = {
  client: TeacherClient;
  sectionId: number;
  /** Changes when the person is back from a deck, which may be decided by now. */
  visits?: number;
  onBack: () => void;
  onOpenDeck: (deckId: number) => void;
};

/** `isEndorsed` would be the endorsement of another teacher, which reads as if this one had already decided. */
const toCard = ({ deck: { subject, authorName, ...deck } }: PendingEndorsement) => ({
  ...deck,
  subjectName: subject.name,
  authorName: authorName ?? 'una persona que no muestra su nombre',
  isEndorsed: false,
  daysToExam: null,
  mastery: null, inReview: 0, learning: 0,
  lockedUnits: [],
});

export function EndorsementsScreen({ client, sectionId, visits, onBack, onOpenDeck }: Props) {
  const { state, outdated, reload } = useLoad(async () => {
    const [sections, pending] = await Promise.all([client.sections(), client.pendingEndorsements(sectionId)]);
    return { section: sections.find((s) => s.sectionId === sectionId), pending };
  }, visits);
  const section = state.status === 'ready' ? state.data.section : undefined;
  return (
    <TeacherFrame title="Mazos por avalar" subtitle={section && `${section.subjectCode} · ${section.sectionName}`} onBack={onBack}>
      <LoadGate state={state} onRetry={reload}>
        {({ pending }) => (
          <>
            <OutdatedNotice reason={outdated} onRetry={reload} text={OUTDATED_ENDORSEMENTS} />
            {pending.length === 0 ? (
              <EmptyState title="No hay mazos por avalar" message="Cuando un estudiante comparta un mazo con esta sección, aparecerá aquí." />
            ) : (
              <>
                <Text style={t.onDarkSecondary}>Abre un mazo para leer sus tarjetas y decidir. Necesitas conexión a internet.</Text>
                <View style={styles.list}>
                  {pending.map((endorsement, index) => (
                    <DeckCard
                      key={endorsement.deck.deckId}
                      deck={toCard(endorsement)}
                      highlighted={index === 0}
                      showMastery={false}
                      onPress={() => onOpenDeck(endorsement.deck.deckId)}
                    />
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </LoadGate>
    </TeacherFrame>
  );
}

const styles = StyleSheet.create({ list: { gap: 12 } });
