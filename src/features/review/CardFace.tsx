// The white card of screen 09: the question and, once turned, the answer with the time it took.
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { StopwatchIcon } from '../../components/icons';
import { colors, fonts, radius } from '../../theme';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { type CardType, spokenFront, splitGap, stepsOf } from './cardContent';
import { timeText } from './reviewTexts';
import { isRightAnswer, type SessionCard } from './sessionData';
import type { AnsweredCard } from './useReviewSession';

const KIND: Record<CardType, string> = {
  basic: 'PREGUNTA',
  image_occlusion: '¿QUÉ HAY EN CADA ZONA?',
  cloze: 'COMPLETA LA FRASE',
  ordering: 'ORDENA LOS PASOS',
};

const OUT_OF_PLACE = 'No va en este lugar';

type Props = {
  card: SessionCard;
  answered?: AnsweredCard;
  /** The image of the card is on screen. */
  onImageReady?: () => void;
  /** Leaves for later a card whose image is missing. */
  onSkip?: () => void;
};

export function CardFace({ card, answered, onImageReady, onSkip }: Props) {
  const gap = card.type === 'cloze' && answered ? splitGap(card.front) : null;
  return (
    <Card3D style={styles.card} contentStyle={styles.content}>
      <View style={styles.top}>
        <Text style={styles.kind}>{KIND[card.type]}</Text>
        <Text style={styles.topic}>{card.topic}</Text>
      </View>
      <Text accessibilityRole="header" accessibilityLabel={gap ? undefined : spokenFront(card.front)} style={styles.front}>
        {gap ? (
          <>
            {gap[0]}
            <Text style={styles.filled}>{card.back}</Text>
            {gap[1]}
          </>
        ) : (
          card.front
        )}
      </Text>
      {card.picture ? <CardImage picture={card.picture} revealed={Boolean(answered)} onReady={onImageReady} onSkip={onSkip} /> : null}
      {answered ? (
        <>
          <View style={styles.line} />
          <Text style={[styles.kind, styles.answerKind]}>RESPUESTA</Text>
          <Answer card={card} />
          {answered.answer === null ? null : <OwnAnswer card={card} answer={answered.answer} />}
          <View style={styles.time}>
            <StopwatchIcon color={colors.textSecondaryOnLight} />
            <Text style={styles.timeText}>{timeText(answered.responseTimeMs, card.averageMs)}</Text>
          </View>
        </>
      ) : null}
    </Card3D>
  );
}

function Answer({ card }: { card: SessionCard }) {
  if (card.picture) return <ZoneList zones={card.picture.zones} />;
  return card.type === 'ordering' ? <Steps steps={stepsOf(card.back)} /> : <Text style={styles.back}>{card.back}</Text>;
}

/** `right`: only for the student's own order, to point out which steps are out of place. */
function Steps({ steps, right }: { steps: string[]; right?: string[] }) {
  const text = right ? styles.ownAnswer : styles.back;
  return (
    <View style={styles.steps}>
      {steps.map((step, i) => {
        const wrong = right !== undefined && step !== right[i];
        return (
          <View key={i} accessible accessibilityLabel={`Paso ${i + 1}: ${step}${wrong ? `. ${OUT_OF_PLACE}` : ''}`} style={styles.step}>
            <Text style={[text, styles.marker]}>{`${i + 1}.`}</Text>
            <View style={styles.stepText}>
              <Text style={text}>{step}</Text>
              {wrong ? <Text style={[styles.ownResult, { color: colors.warningOnLight }]}>{OUT_OF_PLACE}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function OwnAnswer({ card, answer }: { card: SessionCard; answer: string }) {
  const right = isRightAnswer(card, answer);
  if (card.mode === 'order') {
    return (
      <View style={[styles.own, { borderLeftColor: right ? colors.tealText : colors.warningOnLight }]}>
        <Text style={[styles.ownResult, { color: right ? colors.tealText : colors.warningOnLight }]}>
          {right ? 'Los ordenaste bien.' : 'Tu orden no es el correcto:'}
        </Text>
        {right ? null : <Steps steps={stepsOf(answer)} right={stepsOf(card.back)} />}
      </View>
    );
  }
  const verb = card.mode === 'choice' ? 'Elegiste' : 'Escribiste';
  const wrong = card.mode === 'choice' ? 'No es la correcta.' : 'No es igual a la respuesta: compárala y decide tú.';
  return (
    <View style={[styles.own, { borderLeftColor: right ? colors.tealText : colors.warningOnLight }]}>
      <Text style={styles.ownAnswer}>{`${verb}: ${answer}`}</Text>
      <Text style={[styles.ownResult, { color: right ? colors.tealText : colors.warningOnLight }]}>
        {right ? 'Respuesta correcta.' : wrong}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexGrow: 1 },
  content: { gap: 14 },
  top: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  kind: { fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1.2, color: colors.textSecondaryOnLight },
  answerKind: { color: colors.tealText },
  topic: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: '#EEF0F6',
    fontFamily: fonts.bodySemi,
    fontSize: 13,
    color: colors.textOnLight,
  },
  front: { fontFamily: fonts.displaySemi, fontSize: 28, lineHeight: 34, color: colors.textOnLight },
  filled: { color: colors.tealText, textDecorationLine: 'underline' },
  line: { height: 1, backgroundColor: '#E3E6EF' },
  back: { fontFamily: fonts.body, fontSize: 17, lineHeight: 26, color: colors.textOnLight },
  steps: { gap: 8 },
  step: { flexDirection: 'row', gap: 10 },
  marker: { minWidth: 20, fontFamily: fonts.bodySemi, color: colors.textSecondaryOnLight },
  stepText: { flex: 1 },
  own: { gap: 2, paddingLeft: 12, borderLeftWidth: 3 },
  ownAnswer: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textOnLight },
  ownResult: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 20 },
  time: { marginTop: 'auto', paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  timeText: { flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnLight },
});
