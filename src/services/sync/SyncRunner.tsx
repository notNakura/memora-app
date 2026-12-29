// Mounted once in the signed-in area: keeps the local copy in sync (docs/07_sincronizacion.md) and shows the
// notices a sync brings back (an institution suspended or a membership removed).
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Notice } from '../../components/Notice';
import { settleAttempts } from '../../features/assessments/attempts';
import { settleDiagnostics } from '../../features/diagnostic/diagnostic';
import { useSession } from '../../features/auth/session';
import type { AccessNotice } from './applyPull';
import type { SyncDatabase } from './database';
import { onSyncFinished, type SyncOutcome } from './syncNow';
import { useAutoSync } from './useAutoSync';

const settle = async (db: SyncDatabase, userId: number) => {
  const ended = await settleAttempts(db, userId, new Date());
  return (await settleDiagnostics(db, userId, new Date())) || ended;
};

type Shown = { message: string; about?: AccessNotice };

/** New notices take the place of the old ones, which otherwise stay until the person has that institution back. */
function nextNotices(shown: Shown[], { notices, accessNotices, access }: SyncOutcome): Shown[] {
  const next = notices.length ? notices.map((message) => ({ message, about: accessNotices?.find((n) => n.message === message) })) : shown;
  const isOver = ({ about }: Shown) =>
    about && access && (about.kind === 'suspended' ? access.active : access.joined).includes(about.institutionId);
  return next.filter((notice) => !isOver(notice));
}

export function SyncRunner() {
  const { user, withAccess, refreshUser } = useSession();
  useAutoSync({ userId: user?.id ?? null, call: withAccess, settle });

  const userId = user?.id;
  const latestRefresh = useRef(refreshUser);
  latestRefresh.current = refreshUser;
  const [notices, setNotices] = useState<Shown[]>([]);
  useEffect(
    () =>
      onSyncFinished((outcome, owner) => {
        if (owner !== userId) return;
        setNotices((shown) => nextNotices(shown, outcome));
        // A teacher or an administrator may have let them in, changed their role or removed them.
        if (!outcome.error) void latestRefresh.current();
      }),
    [userId],
  );

  if (notices.length === 0) return null;
  return (
    <View style={styles.box}>
      {notices.map(({ message }) => (
        <Notice key={message} message={message} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: 8, paddingHorizontal: 16, paddingTop: 8 } });
