// Invitation of Hoy (6) to turn the daily reminder on (RF-51): for who has it on in their account but was never asked for
// the permission on this phone. The phone only asks when they accept; whatever they answer, it does not come back.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { TextLink } from '../../components/TextLink';
import type { User } from '../../services/api/client';
import { reminderInviteStore } from '../../services/reminderInviteStore';
import { colors, fonts, radius } from '../../theme';
import { formatReminderTime, preferencesOf } from '../profile/preferences';
import { askPermission, wasNeverAsked } from './device';

/** Looked at again on the way back from Ajustes or from the settings of the phone, where it may have been answered. */
function useIsInvited(userId: number, isWanted: boolean) {
  const [isInvited, setInvited] = useState(false);
  /** What was being read when they answered must not bring it back. */
  const answeredBy = useRef<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const look = async () => {
        const invited = isWanted && (await wasNeverAsked()) && !(await reminderInviteStore.isAnswered(userId));
        if (isCurrent && answeredBy.current !== userId) setInvited(invited);
      };
      void look();
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void look();
      });
      return () => {
        isCurrent = false;
        subscription.remove();
      };
    }, [userId, isWanted]),
  );
  const hide = () => {
    answeredBy.current = userId;
    setInvited(false);
  };
  return { isInvited, hide };
}

export function ReminderInvite({ user }: { user: User }) {
  const { notificationsEnabled, reminderTime } = preferencesOf(user);
  const { isInvited, hide } = useIsInvited(user.id, notificationsEnabled);
  if (!isInvited) return null;

  const answer = () => {
    hide();
    return reminderInviteStore.setAnswered(user.id);
  };
  const accept = async () => {
    // Before asking: the phone may close the application while its question is on screen.
    await answer();
    if ((await askPermission()) === 'granted') AccessibilityInfo.announceForAccessibility('Recordatorio diario activado');
  };
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.title}>
        ¿Te recordamos tus repasos?
      </Text>
      <Text style={styles.text}>
        {`Un aviso a las ${formatReminderTime(reminderTime).replaceAll(' ', '\u00a0')}, solo los días que tengas algo por repasar. La hora se cambia en Ajustes.`}
      </Text>
      <View style={styles.actions}>
        <Button3D label="Activar" accessibilityLabel="Activar el recordatorio diario" size="secondary" tone="dark" onPress={() => void accept()} />
        <TextLink label="Ahora no" accessibilityHint="Quita esta invitación. Puedes activarlo después en Ajustes" onPress={() => void answer()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // A quiet row, not a 3D card: the review of the day is what stands out.
  box: { gap: 6, padding: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  title: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  text: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnDark },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 20, rowGap: 4, marginTop: 6 },
});
