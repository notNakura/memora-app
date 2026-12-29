// The way to join a section, in view on every tab of a student who is in none: Hoy (6), Mazos (17) and Evaluar (12).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapFeedback } from '../../components/feedback';
import { EnterIcon } from '../../components/icons';
import type { User } from '../../services/api/client';
import { colors, fonts, radius } from '../../theme';
import { PendingList } from '../onboarding/PendingList';
import { pendingRequests } from '../onboarding/pendingRequests';

export function JoinSectionRow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Unirme a una sección con código"
      onPressIn={tapFeedback}
      onPress={onPress}
      style={({ pressed }) => [styles.join, pressed && styles.joinPressed]}
    >
      <EnterIcon color={colors.textSecondaryOnDark} />
      <Text style={styles.joinText}>Unirme a una sección con código</Text>
    </Pressable>
  );
}

type WithoutSectionProps = { user: Pick<User, 'memberships' | 'enrollments'>; onJoin: () => void; onCheckRequests: () => Promise<boolean> };

/** With the requests nobody has confirmed yet. */
export function WithoutSection({ user, onJoin, onCheckRequests }: WithoutSectionProps) {
  return (
    <View style={styles.group}>
      <PendingList items={pendingRequests(user)} onRefresh={onCheckRequests} />
      <JoinSectionRow onPress={onJoin} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 16 },
  // Dashed edge in inputBorder: the mockup's #2E3970 does not reach 3:1 against the background.
  join: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: radius.field,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.inputBorder,
  },
  joinPressed: { backgroundColor: colors.surface },
  joinText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textSecondaryOnDark },
});
