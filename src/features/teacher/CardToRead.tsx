// A card with its answer, as the teacher reads it before endorsing the deck.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import type { TeacherCard } from '../../services/api/teacher';
import { colors } from '../../theme';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { pictureOf } from '../cardImages/zones';
import { spokenFront, stepsOf } from '../review/cardContent';
import { teacherStyles as t } from './parts';

/**
 * Read as a single element by screen readers, so hundreds of cards do not take several swipes each. Not the ones with an
 * image, which may have a button to download it.
 */
type Props = {
  card: TeacherCard;
  position: number;
  total: number;
  /** In place of its image, for whoever should not see it without asking. */
  picture?: ReactNode;
};
export function CardToRead({ card, position, total, picture: ownPicture }: Props) {
  const { unit, options } = card;
  const picture = pictureOf(card);
  const answer = card.type === 'ordering' ? stepsOf(card.back).map((step, i) => `${i + 1}. ${step}`) : [card.back];
  return (
    <View accessible={!picture}>
      <Card3D contentStyle={styles.card}>
        <Text style={t.onLightSecondary}>
          {`Tarjeta ${position} de ${total} · ${unit ? `Unidad ${unit.number} · ${unit.name}` : 'Sin unidad'}`}
        </Text>
        <Text accessibilityLabel={spokenFront(card.front)} style={t.onLightStrong}>
          {card.front}
        </Text>
        {picture ? (
          (ownPicture ?? (
            <>
              <CardImage picture={picture} revealed />
              <ZoneList zones={picture.zones} />
            </>
          ))
        ) : (
          answer.map((line, i) => (
            <Text key={i} style={t.onLight}>
              {line}
            </Text>
          ))
        )}
        {options.length > 0 ? (
          <View style={styles.options}>
            <Text style={t.onLightSecondary}>Opciones</Text>
            {options.map((option) => (
              <Text key={option.optionId} style={[t.onLight, option.isCorrect && styles.correct]}>
                {`${option.text}${option.isCorrect ? ' (correcta)' : ''}`}
              </Text>
            ))}
          </View>
        ) : null}
      </Card3D>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 14, paddingHorizontal: 16, gap: 6 },
  options: { gap: 4, marginTop: 4 },
  correct: { color: colors.tealText },
});
