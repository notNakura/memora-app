// Bell of the first screen of every role: how many notices are not read yet, and the way to Avisos (7).
import { type Href, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { IconButton3D } from '../../components/IconButton3D';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { colors, fonts, radius } from '../../theme';
import { useSession } from '../auth/session';
import { useOpenOnce } from '../decks/routes';
import { BellIcon } from './noticeIcons';
import { countUnread } from './notices';

/** Counted again when the screen gets the focus and after every sync, which also runs when the app comes back. */
function useUnread(userId: number | null): number {
  const db: SyncDatabase = useSQLiteContext();
  const [unread, setUnread] = useState(0);
  const count = useCallback(() => {
    // A failed read keeps the last count.
    if (userId !== null) countUnread(db, userId).then(setUnread, () => undefined);
  }, [db, userId]);
  useFocusEffect(count);
  useEffect(() => onSyncFinished(count), [count]);
  return unread;
}

export function NoticesButton() {
  const { user } = useSession();
  const unread = useUnread(user?.id ?? null);
  const open = useOpenOnce();
  return (
    <View>
      <IconButton3D accessibilityLabel={unread > 0 ? `Avisos, ${unread} sin leer` : 'Avisos'} onPress={() => open('/notifications' as Href)}>
        <BellIcon color={colors.textOnDark} size={22} />
      </IconButton3D>
      {unread > 0 ? (
        <View aria-hidden style={styles.badge}>
          <Text maxFontSizeMultiplier={1.4} style={styles.count}>
            {unread > 99 ? '99+' : unread}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 22,
    paddingHorizontal: 5,
    paddingVertical: 1,
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.appBackground,
    backgroundColor: colors.amber,
    pointerEvents: 'none',
  },
  count: { fontFamily: fonts.bodySemi, fontSize: 12, lineHeight: 16, color: colors.textOnLight },
});
