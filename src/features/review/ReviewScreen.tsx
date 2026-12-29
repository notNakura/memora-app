// Pantalla 09 · Sesión de repaso (CU-10, RF-11 a RF-15).
// Visual reference: design/pantallas_png/09_Sesion_de_repaso.png
import { type ReactNode, useEffect, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { TextField } from '../../components/form/TextField';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { ProgressBar } from '../../components/ProgressBar';
import { colors, fonts, spacing } from '../../theme';
import { pictureLabel } from '../cardImages/zones';
import { ReportReviewedCard } from '../reports/routes';
import { orderedSteps, spokenFront, type StepPlaces } from './cardContent';
import { CardFace } from './CardFace';
import { MasteredView } from './MasteredView';
import { RatingButtons } from './RatingButtons';
import type { SessionCard } from './sessionData';
import { StepOrder } from './StepOrder';
import { SummaryView } from './SummaryView';
import type { ReviewSession } from './useReviewSession';
import { WhyCard } from './WhyCard';

const REVIEW = {
  close: 'Cerrar repaso',
  loading: 'Preparando tu repaso',
  loadFailed: 'No pudimos abrir tu repaso. Lo que ya respondiste está guardado.',
};
const PRACTICE: typeof REVIEW = {
  close: 'Cerrar práctica',
  loading: 'Preparando tu práctica',
  loadFailed: 'No pudimos abrir tu práctica. Lo que ya respondiste está guardado.',
};
const SAVE_FAILED = 'No pudimos guardar tu respuesta. Elige de nuevo.';

const spokenAnswer = ({ picture, back }: SessionCard) => (picture ? picture.zones.map((z) => z.text).join(', ') : back.replaceAll('|', ', '));
const spokenQuestion = ({ picture, front, steps }: SessionCard) =>
  [
    spokenFront(front),
    ...(picture ? [pictureLabel(picture.zones.length, false)] : []),
    ...(steps.length ? [`${steps.length} pasos para tocar en orden`] : []),
  ].join('. ');

type Props = {
  session: ReviewSession;
  onExit: () => void;
  /** Shown at the end instead of the summary of the day. */
  end?: ReactNode;
  /** Free practice (CU-20): it schedules nothing, so there are no intervals nor "¿Por qué veo esta tarjeta?". */
  practice?: boolean;
};

export function ReviewScreen({ session, onExit, end, practice = false }: Props) {
  const texts = practice ? PRACTICE : REVIEW;
  const { state, notice, flip, rate, skip, imageReady, explain, ignoreNextTap, retry, goOn } = session;
  const shown = 'shown' in state ? state.shown : null;
  const turned = state.phase === 'answer';

  useEffect(() => {
    if (!shown) return;
    const { card, position, total } = shown;
    AccessibilityInfo.announceForAccessibility(
      turned ? `Respuesta: ${spokenAnswer(card)}` : `Tarjeta ${position} de ${total}. ${spokenQuestion(card)}`,
    );
  }, [shown, turned]);

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <IconButton3D accessibilityLabel={texts.close} onPress={onExit}>
            <CloseIcon color={colors.textOnDark} />
          </IconButton3D>
          {shown ? (
            <>
              <ProgressBar value={shown.position / shown.total} />
              <Text accessibilityLabel={`Tarjeta ${shown.position} de ${shown.total}`} style={styles.count}>
                {`${shown.position} / ${shown.total}`}
              </Text>
            </>
          ) : null}
        </View>
        {practice && shown ? <Text style={styles.practice}>Práctica libre: no cambia tus próximos repasos.</Text> : null}
        {/* A new key per face: each one starts at the top and with nothing chosen or written. */}
        <ScrollView
          key={shown ? `${shown.position}-${shown.card.cardId}-${turned}` : state.phase}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {notice ? <Notice message={notice} /> : null}
          {state.phase === 'loading' ? (
            <ActivityIndicator accessibilityLabel={texts.loading} color={colors.amber} size="large" style={styles.fill} />
          ) : null}
          {state.phase === 'error' ? (
            <>
              <Notice tone="error" message={texts.loadFailed} />
              <Button3D label="Intentar de nuevo" onPress={retry} />
            </>
          ) : null}
          {state.phase === 'question' ? <Question card={state.shown.card} onFlip={flip} onSkip={skip} onImageReady={imageReady} /> : null}
          {state.phase === 'answer' ? (
            <>
              <CardFace card={state.shown.card} answered={state.answered} />
              {practice ? null : (
                <WhyCard card={state.shown.card} answered={state.answered} explain={explain} onClose={ignoreNextTap} />
              )}
              {state.shown.card.isPersonal ? null : <ReportReviewedCard card={state.shown.card} onClose={ignoreNextTap} />}
              {state.saveFailed ? <Notice tone="error" message={SAVE_FAILED} /> : null}
              <RatingButtons
                previews={state.answered.previews}
                from={state.answered.at}
                disabled={state.saving}
                showIntervals={!practice}
                onRate={rate}
              />
            </>
          ) : null}
          {state.phase === 'mastered' ? <MasteredView unit={state.unit} onContinue={goOn} /> : null}
          {state.phase === 'done' || state.phase === 'empty' ? (
            (end ?? <SummaryView summary={state.summary} finished={state.phase === 'done'} onExit={onExit} />)
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type QuestionProps = { card: SessionCard; onFlip: (answer: string | null) => void; onSkip: () => void; onImageReady: () => void };

function Question({ card, onFlip, onSkip, onImageReady }: QuestionProps) {
  const [answer, setAnswer] = useState('');
  const [places, setPlaces] = useState<StepPlaces>(() => card.steps.map(() => null));
  const given = card.mode === 'order' ? orderedSteps(card.steps, places) : answer.trim() || null;
  return (
    <>
      <CardFace card={card} onSkip={onSkip} onImageReady={onImageReady} />
      {card.mode === 'choice' ? (
        <View style={styles.options}>
          {card.options.map((option) => (
            <OptionRow key={option.id} title={option.text} selected={answer === option.text} onPress={() => setAnswer(option.text)} />
          ))}
        </View>
      ) : null}
      {card.mode === 'order' ? <StepOrder steps={card.steps} places={places} onChange={setPlaces} /> : null}
      {card.mode === 'typing' ? (
        <TextField
          label="Escribe la respuesta"
          value={answer}
          onChangeText={setAnswer}
          autoCorrect={false}
          autoCapitalize="sentences"
          returnKeyType="done"
          onSubmitEditing={() => onFlip(given)}
        />
      ) : null}
      <Button3D
        label={given ? 'Comprobar' : 'Ver respuesta'}
        accessibilityHint={given ? undefined : 'Puedes verla sin responder'}
        onPress={() => onFlip(given)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.appBackground },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.screenX, paddingVertical: 14 },
  count: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  practice: {
    paddingHorizontal: spacing.screenX,
    paddingBottom: 12,
    fontFamily: fonts.bodySemi,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.mint,
  },
  content: { flexGrow: 1, gap: 20, paddingHorizontal: spacing.screenX, paddingTop: 6, paddingBottom: 28 },
  options: { gap: 10 },
});
