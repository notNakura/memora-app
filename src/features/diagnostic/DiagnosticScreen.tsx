// Pantalla 8 · Evaluación diagnóstica (CU-09, RF-10). Visual reference: design/pantallas_png/08_Evaluacion_diagnostica.png.
// Like in any assessment, it does not tell whether an answer was right.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { IconButton3D } from '../../components/IconButton3D';
import { ChevronLeftIcon } from '../../components/icons';
import { Memo, type MemoPose } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { spokenFront } from '../review/cardContent';
import { plural } from '../review/reviewTexts';
import type { DiagnosticView } from './diagnostic';
import type { DiagnosticSession } from './useDiagnostic';

/** The second tap of a double tap on "Terminar" lands on the result. */
const IGNORE_TAPS_MS = 500;

export function DiagnosticScreen({ session, onExit }: { session: DiagnosticSession; onExit: () => void }) {
  const { state, error, retry, answer } = session;
  const view = state.phase === 'question' ? state.view : null;
  const position = (view?.answered ?? 0) + 1;

  useEffect(() => {
    if (view?.question) AccessibilityInfo.announceForAccessibility(`Pregunta ${position} de ${view.total}. ${spokenFront(view.question.prompt)}`);
    // Once per question, not every time the attempt is read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.question?.questionId]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <IconButton3D accessibilityLabel="Volver" onPress={onExit}>
          <ChevronLeftIcon color={colors.textOnDark} />
        </IconButton3D>
        {view ? (
          <Text accessibilityLabel={`Pregunta ${position} de ${view.total}`} style={styles.count}>
            {`${position} de ${view.total}`}
          </Text>
        ) : null}
      </View>
      <ScrollView key={view?.question?.questionId ?? state.phase} contentContainerStyle={styles.content}>
        {error ? <Notice tone="error" message={error} /> : null}
        {state.phase === 'loading' ? (
          <ActivityIndicator accessibilityLabel="Preparando las preguntas" color={colors.amber} size="large" style={styles.fill} />
        ) : null}
        {state.phase === 'error' ? (
          <>
            <Notice tone="error" message="No pudimos abrir las preguntas de este mazo." />
            <Button3D label="Intentar de nuevo" onPress={() => void retry()} />
          </>
        ) : null}
        {state.phase === 'gone' ? (
          <Message
            pose="resting"
            title="Estas preguntas ya no están disponibles"
            text="Puede que las hayas respondido en otro teléfono o que el mazo haya cambiado. Puedes estudiarlo igual."
            onContinue={onExit}
          />
        ) : null}
        {view?.question ? <Question view={view} question={view.question} onAnswer={(id) => void answer(id)} /> : null}
        {state.phase === 'done' ? <Result view={state.view} onContinue={onExit} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const DONT_KNOW = 'dont-know';
type QuestionProps = { view: DiagnosticView; question: NonNullable<DiagnosticView['question']>; onAnswer: (optionId: number | null) => void };

function Question({ view, question, onAnswer }: QuestionProps) {
  const [chosen, setChosen] = useState<number | typeof DONT_KNOW | null>(null);
  return (
    <>
      {view.answered === 0 ? (
        <View style={styles.texts}>
          <Text accessibilityRole="header" style={styles.title}>
            Antes de empezar, ¿qué ya sabes?
          </Text>
          <Text style={styles.text}>Lo que respondas bien queda como conocido y no lo repasas desde cero.</Text>
        </View>
      ) : null}
      <View>
        <Memo pose="studying" size={96} style={styles.memo} />
        <Card3D contentStyle={styles.card}>
          <Text style={styles.deck}>{view.deckName}</Text>
          <Text accessibilityRole="header" accessibilityLabel={spokenFront(question.prompt)} style={styles.prompt}>
            {question.prompt}
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Opciones" style={styles.options}>
            {question.options.map(({ id, text }) => (
              <OptionRow key={id} tone="light" title={text} selected={chosen === id} onPress={() => setChosen(id)} />
            ))}
            <OptionRow tone="light" title="No lo sé todavía" selected={chosen === DONT_KNOW} onPress={() => setChosen(DONT_KNOW)} />
          </View>
        </Card3D>
      </View>
      {/* Nothing is chosen when a question appears, so the second tap of a double tap finds the button disabled. */}
      <Button3D
        label={view.answered === view.total - 1 ? 'Terminar' : 'Siguiente'}
        accessibilityHint={chosen === null ? 'Elige una opción primero' : undefined}
        disabled={chosen === null}
        onPress={() => onAnswer(chosen === DONT_KNOW ? null : chosen)}
        style={styles.next}
      />
    </>
  );
}

function Result({ view: { deckName, known, toLearn }, onContinue }: { view: DiagnosticView; onContinue: () => void }) {
  const shownAt = useRef(Date.now());
  const learn = toLearn > 0 ? 'Las demás empiezan como nuevas, unas pocas cada día.' : '';
  return (
    <Message
      pose="celebrating"
      title="¡Listo! Ya sabemos por dónde empezar"
      text={known > 0 ? `Las que ya sabes vuelven en unos días, para confirmarlas. ${learn}`.trim() : 'Las tarjetas empiezan como nuevas, unas pocas cada día.'}
      onContinue={() => {
        if (Date.now() - shownAt.current >= IGNORE_TAPS_MS) onContinue();
      }}
    >
      <Text style={styles.text}>{deckName}</Text>
      <View style={styles.stats}>
        <Stat value={known} label={known === 1 ? 'ya la sabes' : 'ya las sabes'} />
        <Stat value={toLearn} label="por aprender" />
      </View>
    </Message>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View accessible accessibilityLabel={`${plural(value, 'tarjeta', 'tarjetas')}: ${label}`} style={styles.stat}>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

type MessageProps = { pose: MemoPose; title: string; text: string; onContinue: () => void; children?: ReactNode };

function Message({ pose, title, text, onContinue, children }: MessageProps) {
  return (
    <>
      <View style={styles.message}>
        <Memo pose={pose} size={130} />
        <Text accessibilityRole="header" style={[styles.title, styles.centered]}>
          {title}
        </Text>
        {children}
        <Text style={[styles.text, styles.centered]}>{text}</Text>
      </View>
      <Button3D label="Continuar" onPress={onContinue} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.appBackground },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: spacing.screenX, paddingVertical: 14 },
  count: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  content: { flexGrow: 1, gap: 18, paddingHorizontal: spacing.screenX, paddingTop: 6, paddingBottom: 28 },
  texts: { gap: 8 },
  title: { ...typography.title, lineHeight: 35 },
  text: { ...typography.body, lineHeight: 24, color: colors.textSecondaryOnDark },
  centered: { textAlign: 'center' },
  memo: { alignSelf: 'flex-end', marginRight: 12, marginTop: -18, marginBottom: -14, zIndex: 1 },
  card: { gap: 6 },
  deck: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnLight },
  prompt: { fontFamily: fonts.displaySemi, fontSize: 22, lineHeight: 28, color: colors.textOnLight },
  options: { gap: 8, marginTop: 8 },
  next: { marginTop: 'auto' },
  message: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignSelf: 'stretch' },
  stat: { flexGrow: 1, minWidth: 120, padding: 14, gap: 2, alignItems: 'center', borderRadius: radius.field, backgroundColor: colors.surface },
  value: { fontFamily: fonts.displaySemi, fontSize: 30, color: colors.textOnDark },
  label: { fontFamily: fonts.body, fontSize: 14, textAlign: 'center', color: colors.textSecondaryOnDark },
});
