// Pantalla 10 · ¿Por qué veo esta tarjeta? (CU-10, RF-52). A sheet over the session, which stays as it was.
// Visual reference: design/pantallas_png/10_Por_que_veo_esta_tarjeta.png
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import type { CardExplanation } from '../../services/review';
import { colors, fonts, radius, spacing } from '../../theme';
import type { SessionCard } from './sessionData';
import type { AnsweredCard } from './useReviewSession';
import { lastReviewText, percent, whyText } from './whyTexts';

const LOAD_FAILED = 'No pudimos leer los datos de esta tarjeta. Inténtalo de nuevo.';

type Props = { card: SessionCard; answered: AnsweredCard; explain: () => Promise<CardExplanation>; onClose: () => void };

export function WhyCard({ card, answered, explain, onClose }: Props) {
  const [why, setWhy] = useState<CardExplanation | null>(null);
  const [failed, setFailed] = useState(false);
  const reduceMotion = useReducedMotion();
  // The rating buttons are right under "Entendido".
  const close = () => {
    onClose();
    setWhy(null);
  };
  const open = async () => {
    setFailed(false);
    try {
      setWhy(await explain());
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <TextLink label="¿Por qué veo esta tarjeta?" onPress={open} style={styles.link} />
      {failed ? <Notice tone="error" message={LOAD_FAILED} /> : null}
      <Modal visible={why !== null} transparent statusBarTranslucent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
        <View style={styles.overlay}>
          {/* The button closes it too; this one is only for touching outside. */}
          <Pressable style={styles.outside} onPress={close} aria-hidden focusable={false} />
          <SafeAreaView edges={['bottom']} accessibilityViewIsModal style={styles.sheet}>
            <View style={styles.handle} />
            {why ? (
              <ScrollView contentContainerStyle={styles.content}>
                <Text accessibilityRole="header" style={styles.title}>
                  ¿Por qué ves esta tarjeta hoy?
                </Text>
                <Text style={styles.front}>{card.front}</Text>
                <Facts why={why} />
                <Text style={styles.reason}>{whyText(why, answered.previews[2], answered.at)}</Text>
                <Button3D label="Entendido" onPress={close} />
              </ScrollView>
            ) : null}
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

function Facts({ why }: { why: CardExplanation }) {
  const recall = why.retrievability === null ? null : percent(why.retrievability);
  const goal = percent(why.targetRetention);
  return (
    <>
      <View style={styles.facts}>
        <Fact label="Último repaso" value={lastReviewText(why.elapsedDays)} />
        {recall === null ? null : <Fact label="La recuerdas al" value={`${recall} %`} highlight />}
      </View>
      {recall === null ? null : (
        <View style={styles.chart}>
          <View style={styles.legend}>
            <Text style={styles.label}>Probabilidad de recordarla</Text>
            <Text style={styles.label}>{`Tu meta: ${goal} %`}</Text>
          </View>
          <View style={styles.track} aria-hidden>
            <View style={[styles.fill, { width: `${recall}%` }]} />
            <View style={[styles.goal, { left: `${goal}%` }]} />
          </View>
        </View>
      )}
    </>
  );
}

function Fact({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.fact}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, highlight && { color: colors.amber }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'center', marginVertical: -8 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(14, 20, 48, 0.65)' },
  outside: { ...StyleSheet.absoluteFill },
  sheet: {
    maxHeight: '92%',
    paddingTop: 26,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderTopWidth: 2,
    borderColor: colors.surfaceEdge,
    backgroundColor: colors.surface,
  },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: radius.pill, backgroundColor: colors.surfaceEdge },
  content: { gap: 18, paddingHorizontal: spacing.screenX, paddingTop: 18, paddingBottom: 28 },
  title: { fontFamily: fonts.display, fontSize: 26, color: colors.textOnDark },
  front: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.field,
    overflow: 'hidden',
    backgroundColor: colors.white,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.textOnLight,
  },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fact: { flexGrow: 1, flexBasis: '45%', padding: 14, gap: 4, borderRadius: radius.field, backgroundColor: colors.appBackground },
  label: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
  value: { fontFamily: fonts.displaySemi, fontSize: 22, color: colors.textOnDark },
  chart: { gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  track: { height: 12, borderRadius: radius.pill, backgroundColor: colors.surfaceEdge },
  fill: { height: 12, borderRadius: radius.pill, backgroundColor: colors.amber },
  goal: { position: 'absolute', top: -4, width: 3, height: 20, borderRadius: 2, backgroundColor: colors.white },
  reason: { fontFamily: fonts.body, fontSize: 15, lineHeight: 23, color: colors.textOnDark },
});
