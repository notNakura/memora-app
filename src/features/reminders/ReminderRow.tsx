// "Recordatorio diario" of Ajustes (23). The preference belongs to the account and the permission to the phone: the switch
// is on only with both, and the phone is asked when the person turns it on, never when the application opens.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import type { Preferences } from '../../services/api/client';
import type { PreferencesPatch } from '../../services/api/profile';
import { colors } from '../../theme';
import { ReminderTimeField } from '../profile/ReminderTimeField';
import { PillButton, rowStyles, SwitchRow } from '../profile/SettingRows';
import { askPermission, type Permission, readPermission } from './device';

const TITLE = 'Recordatorio diario';
export const MISSING = {
  askable: 'A este teléfono le falta tu permiso para mostrar avisos. Activa el recordatorio y te lo pediremos.',
  blocked: 'Este teléfono no permite los avisos de Memora y el recordatorio no llegará. Puedes permitirlos en los ajustes del teléfono.',
};

function usePermission() {
  const [permission, setPermission] = useState<Permission>('unavailable');
  /** Android would ask once more, but the person has just said no. */
  const refused = useRef(false);
  const show = useCallback((next: Permission) => {
    if (next === 'granted') refused.current = false;
    setPermission(next === 'askable' && refused.current ? 'blocked' : next);
  }, []);
  useEffect(() => {
    void readPermission().then(show);
    // Back from the settings of the phone.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void readPermission().then(show);
    });
    return () => subscription.remove();
  }, [show]);
  const ask = async () => {
    const answer = await askPermission();
    refused.current = answer !== 'granted';
    show(answer);
  };
  return { permission, ask };
}

export function ReminderRow({ preferences, save }: { preferences: Preferences; save: (patch: PreferencesPatch) => Promise<void> }) {
  const { permission, ask } = usePermission();
  const missing = permission === 'askable' || permission === 'blocked' ? permission : null;
  const isWanted = preferences.notificationsEnabled;

  const change = async (enabled: boolean) => {
    if (enabled && missing) await ask();
    if (enabled !== isWanted) await save({ notificationsEnabled: enabled });
  };

  return (
    <>
      <SwitchRow title={TITLE} value={isWanted && !missing} onChange={(enabled) => void change(enabled)}>
        <ReminderTimeField title={TITLE} value={preferences.reminderTime} onChange={(hhmm) => save({ reminderTime: hhmm })} />
      </SwitchRow>
      {isWanted && missing ? (
        <View style={styles.missing} accessibilityLiveRegion="polite">
          <Text style={rowStyles.detail}>{MISSING[missing]}</Text>
          {missing === 'blocked' ? (
            <PillButton label="Abrir ajustes del teléfono" variant="outline" onPress={() => void Linking.openSettings()} />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  missing: { gap: 4, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
});
