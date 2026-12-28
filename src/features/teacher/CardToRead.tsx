// A card with its answer, as the teacher reads it before endorsing the deck.
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import type { TeacherCard } from '../../services/api/teacher';
import { colors } from '../../theme';
import { spokenFront, stepsOf } from '../review/cardContent';
import { teacherStyles as t } from './parts';

/** Read as a single element by screen readers, so hundreds of cards do not take several swipes each. */
export function CardToRead({ card, position, total }: { card: TeacherCard; position: number; total: number }) {
  const { unit, options } = card;
  const answer = card.type === 'ordering' ? stepsOf(card.back).map((step, i) => `${i + 1}. ${step}`) : [card.back];
  return (
    <View accessible>
      <Card3D contentStyle={styles.card}>
        <Text style={t.onLightSecondary}>
          {`Tarjeta ${position} de ${total} · ${unit ? `Unidad ${unit.number} · ${unit.name}` : 'Sin unidad'}`}
        </Text>
        <Text accessibilityLabel={spokenFront(card.front)} style={t.onLightStrong}>
          {card.front}
        </Text>
        {answer.map((line, i) => (
          <Text key={i} style={t.onLight}>
            {line}
          </Text>
        ))}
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
        {card.imageUrl ? <Text style={t.onLightSecondary}>Incluye una imagen que la aplicación aún no muestra.</Text> : null}
      </Card3D>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 14, paddingHorizontal: 16, gap: 6 },
  options: { gap: 4, marginTop: 4 },
  correct: { color: colors.tealText },
});
