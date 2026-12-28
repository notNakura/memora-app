// End of a Reto de dominio: what was confirmed, what goes back to review with its right answer, and the badge.
import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { StopwatchIcon } from '../../components/icons';
import { Memo } from '../../components/Memo';
import { colors, fonts, radius } from '../../theme';
import { spokenFront } from '../review/cardContent';
import { plural } from '../review/reviewTexts';
import type { ChallengeResult } from './challengeResult';

/** What was achieved and what comes next, without blaming. */
export function resultTexts({ confirmed, failed }: ChallengeResult) {
  const total = confirmed + failed.length;
  const away = confirmed === 1 ? 'Su próximo repaso se aleja.' : 'Sus próximos repasos se alejan.';
  if (!failed.length) return { title: `¡Confirmaste las ${total}!`, detail: `De verdad las dominas. ${away}` };
  const back = `${plural(failed.length, 'tarjeta vuelve', 'tarjetas vuelven')} a tu repaso, para que no se ${failed.length === 1 ? 'te olvide' : 'te olviden'}.`;
  if (!confirmed) return { title: 'Ya sabes qué repasar', detail: back };
  return { title: `Confirmaste ${confirmed} de ${total}`, detail: `${away} ${back}` };
}

export function ChallengeResultView({ result, onExit }: { result: ChallengeResult; onExit: () => void }) {
  const { failed, earnsBadge } = result;
  const { title, detail } = resultTexts(result);
  useEffect(() => AccessibilityInfo.announceForAccessibility(`${title} ${detail}`), [title, detail]);
  return (
    <>
      <View style={styles.top}>
        <Memo pose={failed.length ? 'studying' : 'celebrating'} tone="white" size={130} />
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      {earnsBadge ? (
        <View accessible accessibilityLabel="Insignia nueva: Primer reto superado. Queda en tu Progreso." style={styles.badge}>
          <View style={styles.medal}>
            <StopwatchIcon color={colors.textOnLight} size={28} />
          </View>
          <View style={styles.badgeTexts}>
            <Text style={styles.badgeLabel}>Insignia nueva</Text>
            <Text style={styles.badgeName}>Primer reto superado</Text>
            <Text style={styles.badgeLabel}>Queda en tu Progreso.</Text>
          </View>
        </View>
      ) : null}
      {failed.length ? (
        <Card3D contentStyle={styles.list}>
          <Text accessibilityRole="header" style={styles.listTitle}>
            {failed.length === 1 ? 'Vuelve a repaso' : 'Vuelven a repaso'}
          </Text>
          {failed.map(({ cardId, front, back }) => (
            <View key={cardId} accessible accessibilityLabel={`${spokenFront(front)}. Respuesta: ${back}`} style={styles.item}>
              <Text style={styles.front}>{front}</Text>
              <Text style={styles.back}>{back}</Text>
            </View>
          ))}
        </Card3D>
      ) : null}
      <Button3D label="Listo" tone="ink" onPress={onExit} style={styles.exit} />
    </>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 12 },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, textAlign: 'center', color: colors.textOnLight },
  detail: { fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 23, textAlign: 'center', color: colors.textOnLight },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: radius.card, backgroundColor: colors.appBackground },
  medal: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    borderWidth: 3,
    borderColor: colors.white,
    backgroundColor: colors.teal,
  },
  badgeTexts: { flex: 1, gap: 2 },
  badgeLabel: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnDark },
  badgeName: { fontFamily: fonts.displaySemi, fontSize: 19, color: colors.textOnDark },
  list: { gap: 14 },
  listTitle: { fontFamily: fonts.displaySemi, fontSize: 20, color: colors.textOnLight },
  item: { gap: 3, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: colors.amber },
  front: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textSecondaryOnLight },
  back: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 22, color: colors.textOnLight },
  exit: { marginTop: 'auto' },
});
