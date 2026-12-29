// Read a student's deck and endorse or reject it (RF-08, RF-44, CU-07). There is no mockup: it follows Detalle del mazo
// (18), with the whole deck instead of three cards and the decision always at hand.
import { useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Confirmation } from '../../components/Confirmation';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { ApiError } from '../../services/api/client';
import type { EndorsementDecision } from '../../services/api/teacher';
import { requestSync } from '../../services/sync/requestSync';
import { colors, spacing } from '../../theme';
import { Sheet } from '../academic/parts';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { CardToRead } from './CardToRead';
import { EmptyState, LoadGate, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { errorReason, plural } from './texts';

type Props = { client: TeacherClient; sectionId: number; deckId: number; onBack: () => void };

/** Limit of the comment in the server. */
const MAX_COMMENT = 300;

export const REVIEW_TEXTS = {
  gone: 'Alguien ya decidió, o su autor lo eliminó o dejó de compartirlo con esta sección.',
  maybeSent: 'Es posible que tu decisión anterior sí haya llegado, aunque no recibimos la respuesta.',
  changed: 'Su autor cambió el mazo mientras lo leías. Ya ves la versión nueva: léela y aválalo si estás de acuerdo.',
  offline: 'Para avalar o rechazar necesitas conexión a internet. Revísala e intenta de nuevo.',
  commentMissing: 'Escribe un comentario para que el autor sepa qué corregir.',
};

/** How it ended, once there is nothing left to decide. */
type Outcome = EndorsementDecision | 'gone' | 'maybeSent';

const isGone = (err: unknown) => err instanceof ApiError && ['ENDORSEMENT_NOT_PENDING', 'DECK_NOT_FOUND'].includes(err.code);
const isNetwork = (err: unknown) => err instanceof ApiError && err.code === 'NETWORK';

export function ReviewDeckScreen({ client, sectionId, deckId, onBack }: Props) {
  const { state, reload, setData } = useLoad(async () => {
    const found = (await client.pendingEndorsements(sectionId)).find((e) => e.deck.deckId === deckId);
    try {
      return found ? { deck: found.deck, cards: await client.deckCards(deckId) } : null;
    } catch (err) {
      if (isGone(err)) return null;
      throw err;
    }
  });
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [deciding, setDeciding] = useState<EndorsementDecision | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  /** «Avalar» asks first. */
  const [confirming, setConfirming] = useState(false);
  // Kept here, so neither an error nor closing the sheet loses it.
  const [comment, setComment] = useState('');
  /** `deciding` only disables the buttons on the next render: a double tap comes before. */
  const working = useRef(false);
  /** A decision was sent and its answer never came. */
  const unanswered = useRef(false);

  const loaded = state.status === 'ready' ? state.data : undefined;
  if (outcome || loaded === null) {
    return <Finished outcome={outcome ?? 'gone'} deckName={loaded?.deck.name ?? ''} onBack={onBack} />;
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

  const decide = async (decision: EndorsementDecision) => {
    if (working.current) return;
    const text = comment.trim();
    if (decision === 'reject' && !text) return setProblem(REVIEW_TEXTS.commentMissing);
    working.current = true;
    setDeciding(decision);
    setProblem(null);
    try {
      if (decision === 'approve') {
        // The server does not tell that the cards changed since they were read.
        const current = await client.deckCards(deckId);
        if (JSON.stringify(current) !== JSON.stringify(cards)) {
          setData({ deck, cards: current });
          return setProblem(REVIEW_TEXTS.changed);
        }
      }
      try {
        await client.decideEndorsement(sectionId, deckId, decision, decision === 'reject' ? text : null);
      } catch (err) {
        if (isNetwork(err)) unanswered.current = true;
        throw err;
      }
      setOutcome(decision);
      void requestSync();
    } catch (err) {
      if (isGone(err)) {
        setOutcome(unanswered.current ? 'maybeSent' : 'gone');
        void requestSync();
      } else setProblem(isNetwork(err) ? REVIEW_TEXTS.offline : errorReason(err));
    } finally {
      working.current = false;
      setDeciding(null);
      setConfirming(false);
    }
  };
  const openSheet = (open: boolean) => {
    setProblem(null);
    setRejecting(open);
  };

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
      <View style={styles.footer}>
        <View style={[styles.item, styles.decision]}>
          {problem && !rejecting ? <Notice tone="error" message={problem} /> : null}
          {confirming ? null : <Text style={t.onDarkSecondary}>Avalar y rechazar requieren conexión a internet.</Text>}
          {confirming ? (
            <Confirmation
              title="¿Avalar este mazo?"
              message={`La sección verá «${deck.name}» como avalado por ti.`}
              confirmLabel={deciding === 'approve' ? 'Avalando…' : 'Sí, avalar mazo'}
              busy={deciding !== null}
              onConfirm={() => void decide('approve')}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <View style={styles.buttons}>
              <Button3D label="Rechazar" tone="dark" onPress={() => openSheet(true)} style={styles.button} />
              <Button3D
                label="Avalar"
                tone="amber"
                onPress={() => {
                  setProblem(null);
                  setConfirming(true);
                }}
                style={styles.button}
              />
            </View>
          )}
        </View>
      </View>
      <Sheet visible={rejecting} title="Rechazar mazo" onClose={() => openSheet(false)}>
        <Text style={t.onDark}>Dile al autor qué debe corregir. Si lo vuelve a compartir con la sección, podrás revisarlo otra vez.</Text>
        <TextField
          label="Comentario para el autor"
          value={comment}
          onChangeText={setComment}
          multiline
          maxLength={MAX_COMMENT}
          editable={deciding === null}
        />
        <Text style={t.onDarkSecondary}>{`${comment.length} de ${MAX_COMMENT} caracteres`}</Text>
        {problem ? <Notice tone="error" message={problem} /> : null}
        <Button3D
          label={deciding === 'reject' ? 'Rechazando…' : 'Rechazar mazo'}
          disabled={deciding !== null}
          onPress={() => void decide('reject')}
        />
      </Sheet>
    </SafeAreaView>
  );
}

function Finished({ outcome, deckName, onBack }: { outcome: Outcome; deckName: string; onBack: () => void }) {
  const texts: Record<Outcome, { title: string; message: string }> = {
    approve: { title: `Avalaste «${deckName}»`, message: 'La sección lo verá como avalado por el profesor.' },
    reject: { title: `Rechazaste «${deckName}»`, message: 'Tu comentario quedó guardado para su autor.' },
    gone: { title: 'Este mazo ya no espera tu aval', message: REVIEW_TEXTS.gone },
    maybeSent: { title: 'Este mazo ya no espera tu aval', message: REVIEW_TEXTS.maybeSent },
  };
  return (
    <TeacherFrame title="Revisar mazo" onBack={onBack}>
      <EmptyState {...texts[outcome]} />
      <Button3D label="Volver a la lista" size="secondary" tone="dark" onPress={onBack} />
    </TeacherFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 20, gap: 12 },
  item: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { gap: 8, marginBottom: 6 },
  footer: { paddingHorizontal: spacing.screenX, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.surfaceEdge },
  decision: { gap: 10 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  button: { flexGrow: 1 },
});
