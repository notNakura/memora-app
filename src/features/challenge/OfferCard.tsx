// The Reto de dominio in Hoy (6): the one proposed or the one left halfway. It can always be left for later.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { StopwatchIcon } from '../../components/icons';
import { colors, fonts, sizes } from '../../theme';
import { plural } from '../review/reviewTexts';
import type { ChallengeOffer } from './challenge';

function textsOf(offer: ChallengeOffer) {
  if (offer.kind === 'paused') {
    return {
      label: 'Reto de dominio en pausa',
      title: `Te ${offer.left === 1 ? 'falta' : 'faltan'} ${plural(offer.left, 'tarjeta', 'tarjetas')}`,
      detail: 'Sigue donde lo dejaste.',
      action: 'Continuar',
      spoken: 'Continuar el reto',
    };
  }
  return {
    label: offer.beforeExam ? 'Reto de dominio antes de tu examen o evaluación' : 'Reto de dominio',
    title: `¿De verdad dominas estas ${offer.cards}?`,
    detail: 'Pocos segundos por pregunta. Las que falles vuelven a repaso.',
    action: `${offer.minutes} min · aceptar`,
    spoken: `Aceptar el reto de ${plural(offer.minutes, 'minuto', 'minutos')}`,
  };
}

export function OfferCard({ offer, onAccept, onPostpone }: { offer: ChallengeOffer; onAccept: () => void; onPostpone: () => void }) {
  const { label, title, detail, action, spoken } = textsOf(offer);
  return (
    <Card3D tone="amber" contentStyle={styles.card}>
      <Ring />
      <Text style={styles.label}>{label}</Text>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.detail}>{detail}</Text>
      <View style={styles.actions}>
        <Button3D label={action} accessibilityLabel={spoken} size="secondary" tone="ink" icon={<StopwatchIcon color={colors.textOnDark} />} onPress={onAccept} />
        <Pressable accessibilityRole="button" accessibilityLabel="Ahora no" accessibilityHint="Oculta el reto por unos días" onPress={onPostpone} style={styles.later}>
          <Text style={styles.laterText}>Ahora no</Text>
        </Pressable>
      </View>
    </Card3D>
  );
}

/** Cut by the edge of the card, behind the words. */
function Ring() {
  return (
    <View aria-hidden style={styles.ring}>
      <Svg width={150} height={150} viewBox="0 0 150 150" fill="none" strokeWidth={20} strokeLinecap="round">
        <Path d="M75 10a65 65 0 1 1 0 130a65 65 0 1 1 0-130" stroke={TRACK} />
      </Svg>
    </View>
  );
}

// Tones of the design that are not tokens.
const TRACK = '#E39E33';
const TEXT_ON_AMBER = '#3A2A08';

const styles = StyleSheet.create({
  card: { gap: 4, overflow: 'hidden' },
  ring: { position: 'absolute', top: -34, right: -46 },
  label: { fontFamily: fonts.bodySemi, fontSize: 14, color: TEXT_ON_AMBER },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, maxWidth: 250, color: colors.textOnLight },
  detail: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20, color: TEXT_ON_AMBER },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 4, marginTop: 10 },
  later: { minHeight: sizes.minTouch, minWidth: sizes.minTouch, justifyContent: 'center', paddingHorizontal: 6 },
  laterText: { fontFamily: fonts.bodySemi, fontSize: 15, textDecorationLine: 'underline', color: colors.textOnLight },
});
