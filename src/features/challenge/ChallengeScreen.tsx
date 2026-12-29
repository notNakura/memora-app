// Pantalla 11 · Reto de dominio (CU-11, RF-16, RF-17).
// Visual reference: design/pantallas_png/11_Reto_de_dominio.png
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useEffect } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon } from '../../components/icons';
import { Memo } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { Surface3D } from '../../components/Surface3D';
import { colors, depth, fonts, radius, sizes, spacing } from '../../theme';
import { spokenFront } from '../review/cardContent';
import { plural } from '../review/reviewTexts';
import type { ChallengeOffer, ChallengeQuestion, ChallengeView } from './challenge';
import { ChallengeResultView } from './ChallengeResultView';
import { type ChallengeSession, isLargeLetter } from './useChallenge';

const PAUSE = 'Pausar o pedir más tiempo';

const readyText = ({ cards, secondsPerQuestion }: Extract<ChallengeOffer, { kind: 'new' }>) =>
  `Son ${cards} preguntas y tienes ${secondsPerQuestion} segundos para cada una. El reloj corre desde la primera. Puedes pausarlo o pedir más tiempo; si sales, queda en pausa y lo sigues desde Hoy durante un día. Las que falles vuelven a repaso.`;

type Props = { session: ChallengeSession; onExit: () => void };

export function ChallengeScreen({ session, onExit }: Props) {
  const { state, usedMs, notice, error, prepare, start, answer, pause, resume } = session;
  const view = state.phase === 'question' ? state.view : null;
  const question = view && state.phase === 'question' && !state.paused ? view.question : null;
  const isLast = view !== null && view.answered === view.total - 1;
  const isLarge = isLargeLetter(useWindowDimensions().fontScale);

  useEffect(() => {
    if (!question || !view) return;
    const place = isLast ? 'Última pregunta' : `Pregunta ${view.answered + 1} de ${view.total}`;
    AccessibilityInfo.announceForAccessibility(`${notice ?? ''} ${place}. ${spokenFront(question.prompt)}`.trim());
    // Once per question, not every time something else on screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question?.cardId]);

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <IconButton3D tone="ink" accessibilityLabel="Salir del reto" onPress={onExit}>
          <CloseIcon color={colors.textOnDark} />
        </IconButton3D>
        <Text accessibilityRole="header" style={styles.title}>
          Reto de dominio
        </Text>
        {view ? (
          <Text accessibilityLabel={`Pregunta ${view.answered + 1} de ${view.total}`} style={styles.count}>
            {`${view.answered + 1} / ${view.total}`}
          </Text>
        ) : (
          <View style={styles.noCount} />
        )}
      </View>
      <ScrollView key={question?.cardId ?? state.phase} contentContainerStyle={styles.content}>
        <View style={styles.column}>
          {error ? <Notice tone="error" message={error} /> : null}
          {state.phase === 'loading' ? <ActivityIndicator accessibilityLabel="Abriendo el reto" color={colors.textOnLight} size="large" /> : null}
          {state.phase === 'error' ? (
            <Message title="No pudimos abrir el reto" text="Lo que ya respondiste está guardado.">
              <Button3D label="Intentar de nuevo" tone="ink" onPress={() => void prepare()} />
            </Message>
          ) : null}
          {state.phase === 'ready' ? (
            <Message title="Antes de empezar" text={readyText(state.offer)}>
              <Button3D label="Empezar ahora" tone="ink" onPress={() => void start()} />
              <Text style={styles.help}>Si vuelves atrás ahora, el reto te espera en Hoy.</Text>
            </Message>
          ) : null}
          {state.phase === 'none' ? (
            <Message title="Ahora no hay ningún reto" text="Te propondremos uno en Hoy cuando tengas suficientes tarjetas dominadas.">
              <Button3D label="Volver" tone="ink" onPress={onExit} />
            </Message>
          ) : null}
          {question ? <Countdown question={question} usedMs={usedMs} /> : null}
          {question && state.phase === 'question' ? <Question question={question} isLast={isLast} chosen={state.chosen} onAnswer={(id) => void answer(id)} /> : null}
          {view && !question ? <Paused view={view} notice={notice} onResume={(more) => void resume(more)} /> : null}
          {view ? <Counts view={view} /> : null}
          {question && notice ? <Text style={styles.notice}>{notice}</Text> : null}
          {state.phase === 'done' ? <ChallengeResultView result={state.result} onExit={onExit} /> : null}
        </View>
      </ScrollView>
      {question ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={PAUSE}
          onPressIn={tapFeedback}
          onPress={() => void pause()}
          style={({ pressed }) => [styles.pause, pressed && styles.pausePressed]}
        >
          <Text style={styles.pauseText}>{isLarge ? 'Pausar' : PAUSE}</Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const RING = 200;
const STROKE = 14;

/** The number says it; the ring, in steps of one second, only goes with it. */
function Countdown({ question: { limitMs }, usedMs }: { question: ChallengeQuestion; usedMs: number }) {
  // With a larger system letter the ring gets smaller, so the options still fit on screen.
  const isLarge = isLargeLetter(useWindowDimensions().fontScale);
  const size = isLarge ? 120 : RING;
  const seconds = Math.ceil(Math.max(0, limitMs - usedMs) / 1000);
  const r = (RING - STROKE) / 2;
  const length = 2 * Math.PI * r;
  const left = Math.min(1, (seconds * 1000) / limitMs);
  return (
    <View style={styles.countdown}>
      <View accessible accessibilityRole="timer" accessibilityLabel={seconds === 1 ? 'Queda 1 segundo' : `Quedan ${seconds} segundos`} style={{ width: size, height: size }}>
        <Svg width={size} height={size} viewBox={`0 0 ${RING} ${RING}`}>
          <Circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke={TRACK} strokeWidth={STROKE} />
          <Circle
            {...{ cx: RING / 2, cy: RING / 2, r, fill: 'none', stroke: colors.textOnLight, strokeWidth: STROKE, strokeLinecap: 'round' }}
            strokeDasharray={[length * left, length]}
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        </Svg>
        <View style={styles.number}>
          <Text maxFontSizeMultiplier={1} style={[styles.seconds, isLarge && styles.secondsLarge]}>
            {seconds}
          </Text>
          <Text maxFontSizeMultiplier={isLarge ? 1 : 1.3} style={styles.secondsLabel}>
            {seconds === 1 ? 'segundo' : 'segundos'}
          </Text>
        </View>
      </View>
      {isLarge ? null : <Memo pose="challenge" tone="white" size={76} style={styles.memo} />}
    </View>
  );
}

type QuestionProps = { question: ChallengeQuestion; isLast: boolean; chosen: number | null; onAnswer: (optionId: number) => void };

function Question({ question, isLast, chosen, onAnswer }: QuestionProps) {
  // Two per row, or one when the words would be cut in the middle.
  const isLarge = isLargeLetter(useWindowDimensions().fontScale);
  return (
    <View>
      <View style={styles.behind} />
      <Card3D contentStyle={styles.card}>
        {isLast ? <Text style={styles.last}>Última pregunta</Text> : null}
        <Text accessibilityRole="header" accessibilityLabel={spokenFront(question.prompt)} style={styles.prompt}>
          {question.prompt}
        </Text>
        <View style={styles.options}>
          {question.options.map(({ id, text }) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: chosen === id }}
              onPressIn={tapFeedback}
              onPress={() => onAnswer(id)}
              style={[styles.option, { flexBasis: isLarge ? '100%' : '45%' }]}
            >
              {({ pressed }) => (
                <Surface3D tone={chosen === id ? 'ink' : 'paper'} depth={depth.button} radius={radius.field} pressed={pressed} style={styles.optionSurface} faceStyle={styles.optionFace}>
                  <Text style={[styles.optionText, { color: chosen === id ? colors.textOnDark : colors.textOnLight }]}>{text}</Text>
                </Surface3D>
              )}
            </Pressable>
          ))}
        </View>
      </Card3D>
    </View>
  );
}

/** The question is hidden: its time is not running. */
function Paused({ view, notice, onResume }: { view: ChallengeView; notice: string | null; onResume: (withMoreTime: boolean) => void }) {
  const { limitMs, usedMs } = view.question!;
  const left = plural(Math.ceil(Math.max(0, limitMs - usedMs) / 1000), 'segundo', 'segundos');
  const text = `El reloj está detenido. Tienes ${left} para esta pregunta.`;
  useEffect(() => AccessibilityInfo.announceForAccessibility(`En pausa. ${text}`), [text]);
  return (
    <Message title="En pausa" text={notice ? `${notice} ${text}` : text}>
      <Button3D label="Continuar" tone="ink" onPress={() => onResume(false)} />
      <Button3D label={`Continuar con ${view.secondsPerQuestion} s más`} tone="paper" onPress={() => onResume(true)} />
      <Text style={styles.help}>Si sales, puedes seguirlo desde Hoy durante un día. Para tener más tiempo siempre, elige Tiempo extendido en Perfil.</Text>
    </Message>
  );
}

function Counts({ view: { answered, confirmed } }: { view: ChallengeView }) {
  const failed = answered - confirmed;
  return (
    <View style={styles.counts}>
      <View accessible style={[styles.tile, { backgroundColor: colors.appBackground }]}>
        <Text style={[styles.value, { color: colors.textOnDark }]}>{confirmed}</Text>
        <Text style={[styles.tileLabel, { color: SOFT_TEXT }]}>{confirmed === 1 ? 'confirmada' : 'confirmadas'}</Text>
      </View>
      <View accessible style={[styles.tile, { backgroundColor: colors.cream }]}>
        <Text style={[styles.value, { color: colors.textOnLight }]}>{failed}</Text>
        <Text style={[styles.tileLabel, { color: TEXT_ON_CREAM }]}>{failed === 1 ? 'vuelve a repaso' : 'vuelven a repaso'}</Text>
      </View>
    </View>
  );
}

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Card3D contentStyle={styles.message}>
      <Text accessibilityRole="header" style={styles.messageTitle}>
        {title}
      </Text>
      <Text style={styles.messageText}>{text}</Text>
      {children}
    </Card3D>
  );
}

// Tones of the design that are not tokens.
const TRACK = '#D99428';
const SOFT_TEXT = '#D6DAEA';
const TEXT_ON_CREAM = '#5A3A00';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.amber },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: spacing.screenX, paddingTop: 14, paddingBottom: 6 },
  title: { flexShrink: 1, fontFamily: fonts.displaySemi, fontSize: 20, textAlign: 'center', color: colors.textOnLight },
  count: { flexShrink: 0, minWidth: sizes.minTouch, textAlign: 'right', fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  noCount: { width: sizes.minTouch },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: spacing.screenX, paddingTop: 14, paddingBottom: 20 },
  column: { flexGrow: 1, width: '100%', maxWidth: 560, gap: spacing.block },
  countdown: { alignItems: 'center' },
  number: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  seconds: { fontFamily: fonts.display, fontSize: 76, lineHeight: 80, color: colors.textOnLight, fontVariant: ['tabular-nums'] },
  secondsLarge: { fontSize: 46, lineHeight: 50 },
  secondsLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textOnLight },
  memo: { position: 'absolute', right: 0, bottom: -10 },
  behind: {
    ...StyleSheet.absoluteFill,
    bottom: depth.card,
    borderRadius: radius.card,
    backgroundColor: colors.appBackground,
    transform: [{ translateX: 6 }, { translateY: -8 }, { rotate: '2deg' }],
  },
  card: { gap: 14 },
  last: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textSecondaryOnLight },
  prompt: { fontFamily: fonts.displaySemi, fontSize: 22, lineHeight: 28, color: colors.textOnLight },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { flexGrow: 1, flexShrink: 1 },
  optionSurface: { flexGrow: 1 },
  optionFace: { minHeight: 56, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  optionText: { fontFamily: fonts.displaySemi, fontSize: 15, lineHeight: 19 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: 130, gap: 2, paddingVertical: 14, paddingHorizontal: 16, borderRadius: radius.field },
  value: { fontFamily: fonts.display, fontSize: 26 },
  tileLabel: { fontFamily: fonts.body, fontSize: 13 },
  notice: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 20, textAlign: 'center', color: colors.textOnLight },
  pause: {
    alignSelf: 'center',
    minHeight: sizes.minTouch,
    justifyContent: 'center',
    marginHorizontal: spacing.screenX,
    marginTop: 8,
    marginBottom: 16,
    paddingHorizontal: 20,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: colors.textOnLight,
    borderRadius: radius.pill,
  },
  pausePressed: { backgroundColor: TRACK },
  pauseText: { fontFamily: fonts.bodySemi, fontSize: 15, textAlign: 'center', color: colors.textOnLight },
  message: { gap: 14 },
  messageTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.textOnLight },
  messageText: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.textOnLight },
  help: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
});
