// Pantalla 13 · Presentar evaluación (CU-13, RF-19, RF-27).
// Visual reference: design/pantallas_png/13_Presentar_evaluacion.png. It never tells whether an answer was right.
import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon, StopwatchIcon } from '../../components/icons';
import { Memo } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { colors, fonts, radius, sizes, spacing, typography } from '../../theme';
import { READ_ONLY_MESSAGE } from '../../services/sync';
import { spokenFront } from '../review/cardContent';
import { clockText, timeLeft } from './attemptClock';
import type { AttemptQuestion, AttemptView } from './attempts';
import { ELSEWHERE, refusalText, VOIDED } from './assessmentTexts';
import type { AttemptSession } from './useAttempt';

type Props = { session: AttemptSession; onExit: () => void };

export function AttemptScreen({ session, onExit }: Props) {
  const { state, now, notice, error, wasVoided, reload, answer, mark, pause, resume } = session;
  const attempt = state.phase === 'ready' ? state.attempt : null;
  const question = attempt && !attempt.clock.pausedAt ? attempt.question : null;
  const left = attempt ? timeLeft(attempt.clock, now) : null;
  const position = (attempt?.answered ?? 0) + 1;
  const total = attempt?.total ?? 0;

  useEffect(() => {
    if (question) AccessibilityInfo.announceForAccessibility(`${notice ?? ''} Pregunta ${position} de ${total}. ${spokenFront(question.prompt)}`.trim());
    // Once per question, not every time the attempt is read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question?.questionId]);

  // Leaving a question first stops the clock and says so. If that could not be saved, it does not keep the person here.
  const pausesFirst = question !== null && !error;
  const leave = () => (pausesFirst ? void pause() : onExit());
  useFocusEffect(
    useCallback(() => {
      if (!pausesFirst) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        void pause();
        return true;
      });
      return () => back.remove();
    }, [pausesFirst, pause]),
  );

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <IconButton3D accessibilityLabel="Salir de la evaluación" onPress={leave}>
          <CloseIcon color={colors.textOnDark} />
        </IconButton3D>
        {question ? <Text style={styles.count}>{`Pregunta ${position} de ${total}`}</Text> : null}
        {question && left && left.totalMs !== null ? <Timer ms={left.totalMs} /> : <View style={styles.noTimer} />}
      </View>
      {question ? <Steps answered={position - 1} total={total} /> : null}
      <ScrollView key={question?.questionId ?? state.phase} contentContainerStyle={styles.content}>
        {error ? <Notice tone="error" message={error} /> : null}
        {state.phase === 'loading' ? (
          <ActivityIndicator accessibilityLabel="Abriendo tu evaluación" color={colors.amber} size="large" style={styles.loading} />
        ) : null}
        {state.phase === 'error' ? (
          <>
            <Notice tone="error" message="No pudimos abrir tu evaluación. Lo que ya respondiste está guardado." />
            <Button3D label="Intentar de nuevo" onPress={() => void reload()} />
          </>
        ) : null}
        {state.phase === 'gone' ? (
          <Message
            title={wasVoided ? 'Se anuló este intento' : 'Este intento ya no está en el teléfono'}
            text={wasVoided ? VOIDED : 'Vuelve a Evaluar para ver cómo quedó la evaluación.'}
          >
            <Button3D label="Volver a Evaluar" onPress={onExit} />
          </Message>
        ) : null}
        {attempt && !question ? <NoQuestion attempt={attempt} onResume={() => void resume()} onExit={onExit} /> : null}
        {attempt && question ? (
          <>
            {notice ? <Notice message={notice} /> : null}
            <Question
              key={question.questionId}
              title={attempt.title}
              question={question}
              questionLeftMs={left?.questionMs ?? null}
              isLast={position === total}
              onPause={left && (left.totalMs !== null || left.questionMs !== null) ? () => void pause() : null}
              onMark={(optionId) => void mark(question.questionId, optionId)}
              onAnswer={(optionId) => void answer(question.questionId, optionId)}
            />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Timer({ ms }: { ms: number }) {
  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={`Tiempo restante: ${clockText(ms)}`} style={styles.timer}>
      <StopwatchIcon color={colors.textOnLight} />
      <Text style={styles.timerText}>{clockText(ms)}</Text>
    </View>
  );
}

/** One mark per question: done, current and to come. The numbers above say the same. Not green: it would look like a right answer. */
function Steps({ answered, total }: { answered: number; total: number }) {
  return (
    <View aria-hidden style={[styles.steps, { gap: total > 20 ? 2 : 4 }]}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.step, { backgroundColor: i < answered ? colors.textSecondaryOnDark : i === answered ? colors.white : colors.surfaceEdge }]} />
      ))}
    </View>
  );
}

type QuestionProps = {
  title: string;
  question: AttemptQuestion;
  questionLeftMs: number | null;
  isLast: boolean;
  /** Null without a limit: there is no clock to stop. */
  onPause: (() => void) | null;
  onMark: (optionId: number) => void;
  onAnswer: (optionId: number | null) => void;
};

/** Taps on the button this soon after a question comes back with its mark are ignored. */
const IGNORE_TAPS_MS = 500;

function Question({ title, question, questionLeftMs, isLast, onPause, onMark, onAnswer }: QuestionProps) {
  // The one left marked, after a pause or with the application closed.
  const [selected, setSelected] = useState(question.marked);
  // Nothing is chosen when a new question appears, so the second tap of a double tap finds the button disabled. When it
  // comes back with its mark, that second tap is ignored.
  const canAnswer = selected !== null || question.options.length === 0;
  const readyAt = useRef(question.marked === null ? 0 : Date.now() + IGNORE_TAPS_MS);
  const choose = (optionId: number) => {
    setSelected(optionId);
    onMark(optionId);
  };
  return (
    <>
      <Card3D contentStyle={styles.card}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text accessibilityRole="header" accessibilityLabel={spokenFront(question.prompt)} style={styles.prompt}>
          {question.prompt}
        </Text>
        {questionLeftMs !== null ? <Text style={styles.questionTime}>{`${clockText(questionLeftMs)} para esta pregunta`}</Text> : null}
      </Card3D>
      <View accessibilityRole="radiogroup" accessibilityLabel="Opciones" style={styles.options}>
        {question.options.map((option) => (
          <OptionRow key={option.id} title={option.text} selected={selected === option.id} onPress={() => choose(option.id)} />
        ))}
      </View>
      <View style={styles.actions}>
        {onPause ? <Button3D label="Pausar" size="secondary" tone="dark" onPress={onPause} /> : null}
        <Button3D
          label={isLast ? 'Terminar' : 'Siguiente'}
          accessibilityHint={canAnswer ? undefined : 'Elige una opción primero'}
          disabled={!canAnswer}
          onPress={() => (Date.now() < readyAt.current ? undefined : onAnswer(selected))}
        />
      </View>
    </>
  );
}

/** Refused, of another phone, suspended or paused; a finished one shows its results (14). The question is hidden in a pause: its time is not running. */
function NoQuestion({ attempt, onResume, onExit }: { attempt: AttemptView; onResume: () => void; onExit: () => void }) {
  const back = <Button3D label="Volver a Evaluar" onPress={onExit} />;
  if (attempt.refusal !== null) return <Message title="Este intento no cuenta" text={refusalText(attempt.refusal)}>{back}</Message>;
  if (!attempt.startedHere) return <Message title="Evaluación en curso" text={ELSEWHERE}>{back}</Message>;
  if (attempt.isSuspended) return <Message title="Evaluación en curso" text={READ_ONLY_MESSAGE}>{back}</Message>;
  const isTimed = attempt.clock.limits.totalMs !== null || attempt.clock.limits.questionMs !== null;
  return <Paused isTimed={isTimed} onResume={onResume} onExit={onExit} />;
}

function Paused({ isTimed, onResume, onExit }: { isTimed: boolean; onResume: () => void; onExit: () => void }) {
  const text = `${isTimed ? 'El reloj está detenido y lo que dure la pausa queda registrado como tiempo extra.' : 'Lo que ya respondiste está guardado.'} Si sales, sigue en pausa: podrás continuar desde Hoy o Evaluar, en este teléfono.`;
  useEffect(() => AccessibilityInfo.announceForAccessibility(`En pausa. ${text}`), [text]);
  return (
    <Message title="En pausa" text={text}>
      <Button3D label="Continuar" onPress={onResume} />
      <Button3D label="Salir y seguir después" size="secondary" tone="dark" onPress={onExit} />
    </Message>
  );
}

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <View style={styles.message}>
      <Memo pose="resting" size={110} />
      <Text accessibilityRole="header" style={styles.messageTitle}>
        {title}
      </Text>
      <Text style={styles.messageText}>{text}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.appBackground },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: spacing.screenX, paddingTop: 14 },
  count: { flexShrink: 1, fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnDark, textAlign: 'center' },
  noTimer: { width: sizes.minTouch },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.teal },
  timerText: { fontFamily: fonts.displaySemi, fontSize: 16, color: colors.textOnLight, fontVariant: ['tabular-nums'] },
  steps: { flexDirection: 'row', paddingHorizontal: spacing.screenX, paddingTop: 16 },
  step: { flex: 1, height: 6, borderRadius: radius.pill },
  content: { flexGrow: 1, gap: 14, paddingHorizontal: spacing.screenX, paddingTop: 20, paddingBottom: 28 },
  loading: { flex: 1 },
  card: { gap: 10 },
  cardTitle: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnLight },
  prompt: { fontFamily: fonts.displaySemi, fontSize: 21, lineHeight: 27, color: colors.textOnLight },
  questionTime: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnLight, fontVariant: ['tabular-nums'] },
  options: { gap: 6 },
  actions: { marginTop: 'auto', paddingTop: 10, gap: 12 },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  messageTitle: { ...typography.title, fontSize: 26, textAlign: 'center' },
  messageText: { ...typography.body, lineHeight: 22, textAlign: 'center' },
});
