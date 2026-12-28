// Offers the diagnostic of one deck: from its detail (18) or before a review that would start it.
import { StyleSheet, Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { colors, fonts } from '../../theme';
import { plural } from '../review/reviewTexts';

type Props = { title: string; questions: number; /** Which one, when there are several. */ spoken?: string; onStart: () => void };

export function OfferCard({ title, questions, spoken, onStart }: Props) {
  return (
    <Card3D contentStyle={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.detail}>{`${plural(questions, 'pregunta', 'preguntas')}, sin límite de tiempo. Lo que ya sabes no lo repasas desde cero.`}</Text>
      <Button3D label="Responder" accessibilityLabel={spoken} size="secondary" tone="ink" onPress={onStart} style={styles.action} />
    </Card3D>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6 },
  title: { fontFamily: fonts.displaySemi, fontSize: 21, lineHeight: 27, color: colors.textOnLight },
  detail: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  action: { alignSelf: 'flex-start', marginTop: 8 },
});
