// "Vista previa" of Detalle del mazo (18): only the questions. Each one opens its answer, one at a time.
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { ChevronDownIcon } from '../../components/icons';
import { colors, fonts, sizes, typography } from '../../theme';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { spokenFront } from '../review/cardContent';
import type { DeckContent } from './deckDetail';

type PreviewCard = DeckContent['preview'][number];
type Props = {
  cards: PreviewCard[];
  /** Why the answers cannot be seen yet; null when they can. */
  locked: string | null;
  /** Reportar error (20), with the answer of the open card. */
  report?: (card: PreviewCard) => ReactNode;
};

export function DeckPreview({ cards, locked, report }: Props) {
  const [openId, setOpenId] = useState<number | null>(null);
  if (cards.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={typography.label}>
        Vista previa
      </Text>
      <Text style={typography.secondary}>{locked ?? 'Toca una pregunta para ver su respuesta.'}</Text>
      {cards.map((card) => {
        if (locked !== null) {
          return (
            <Card3D key={card.cardId} contentStyle={styles.card}>
              <View style={styles.question}>
                <Text accessibilityLabel={spokenFront(card.front)} style={styles.front}>
                  {card.front}
                </Text>
              </View>
            </Card3D>
          );
        }
        const open = card.cardId === openId;
        return (
          <View key={card.cardId} style={styles.section}>
            <Card3D contentStyle={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={spokenFront(card.front)}
                accessibilityHint={open ? 'Oculta la respuesta' : 'Muestra la respuesta'}
                aria-expanded={open}
                onPressIn={tapFeedback}
                onPress={() => setOpenId(open ? null : card.cardId)}
                style={styles.question}
              >
                <Text style={styles.front}>{card.front}</Text>
                <View style={open && styles.up}>
                  <ChevronDownIcon color={colors.textSecondaryOnLight} />
                </View>
              </Pressable>
              {open ? (
                <View style={styles.answer}>
                  {card.picture ? (
                    <>
                      <CardImage picture={card.picture} revealed />
                      <ZoneList zones={card.picture.zones} />
                    </>
                  ) : (
                    <Text style={styles.back}>{card.back}</Text>
                  )}
                </View>
              ) : null}
            </Card3D>
            {open ? report?.(card) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  card: { padding: 0 },
  question: { minHeight: sizes.minTouch, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  front: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  up: { transform: [{ rotate: '180deg' }] },
  answer: { gap: 12, paddingHorizontal: 16, paddingBottom: 14 },
  back: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnLight },
});
