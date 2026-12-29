// Mounted once in the signed-in area: keeps the local copy in sync (docs/07_sincronizacion.md) and shows the
// notices a sync brings back (a membership removed, a change refused) and the institutions suspended now.
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Notice } from '../../components/Notice';
import { settleAttempts } from '../../features/assessments/attempts';
import { settleDiagnostics } from '../../features/diagnostic/diagnostic';
import { useSession } from '../../features/auth/session';
import { type AccessNotice, suspendedNotices } from './applyPull';
import type { SyncDatabase } from './database';
import { onSyncFinished, type SyncOutcome } from './syncNow';
import { useAutoSync } from './useAutoSync';

const settle = async (db: SyncDatabase, userId: number) => {
  const ended = await settleAttempts(db, userId, new Date());
  return (await settleDiagnostics(db, userId, new Date())) || ended;
};

/** What the syncs told: the latest notice about each institution, and the others, which stay until a sync brings new ones. */
type Told = { lost: ReadonlyMap<number, AccessNotice>; others: string[] };
const NOTHING: Told = { lost: new Map(), others: [] };

function nextTold(told: Told, { notices, accessNotices = [], access }: SyncOutcome): Told {
  const lost = new Map(told.lost);
  for (const notice of accessNotices) lost.set(notice.institutionId, notice);
  for (const id of access?.joined ?? []) if (lost.get(id)?.kind === 'removed') lost.delete(id);
  const others = notices.filter((message) => !accessNotices.some((n) => n.message === message));
  return { lost, others: notices.length ? others : told.others };
}

/** The suspensions are the ones the phone has now; a sync may have said more of them (the changes it discarded). */
function messagesOf({ lost, others }: Told, suspended: AccessNotice[]): string[] {
  const current = suspended.map((notice) => {
    const told = lost.get(notice.institutionId);
    return told?.kind === 'suspended' ? told : notice;
  });
  const removed = [...lost.values()].filter((notice) => notice.kind === 'removed');
  // Two institutions with the same name would say the same.
  return [...new Set([...[...current, ...removed].map((notice) => notice.message), ...others])];
}

/** Of the height of the screen. The rest of the notices is read by scrolling: with large text they would leave no room for the application. */
const MAX_HEIGHT = 0.25;

export function SyncRunner() {
  const db: SyncDatabase = useSQLiteContext();
  const { user, withAccess, refreshUser } = useSession();
  useAutoSync({ userId: user?.id ?? null, call: withAccess, settle });

  const userId = user?.id;
  const latestRefresh = useRef(refreshUser);
  latestRefresh.current = refreshUser;
  const [told, setTold] = useState(NOTHING);
  const [suspended, setSuspended] = useState<AccessNotice[]>([]);
  useEffect(() => {
    setTold(NOTHING);
    setSuspended([]);
    if (userId === undefined) return;
    let latest = 0;
    // From the phone, so they are back when the application opens again, also without a connection.
    const readSuspended = async () => {
      const id = ++latest;
      const read = await suspendedNotices(db, userId).catch(() => null);
      if (read && id === latest) setSuspended(read);
    };
    void readSuspended();
    const stop = onSyncFinished((outcome, owner) => {
      if (owner !== userId) return;
      setTold((before) => nextTold(before, outcome));
      void readSuspended();
      // A teacher or an administrator may have let them in, changed their role or removed them.
      if (!outcome.error) void latestRefresh.current();
    });
    return () => {
      latest = -1;
      stop();
    };
  }, [db, userId]);

  const { height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const messages = messagesOf(told, suspended);
  if (messages.length === 0) return null;
  return (
    <ScrollView testID="sync-notices" style={[styles.box, { marginTop: top, maxHeight: height * MAX_HEIGHT }]} contentContainerStyle={styles.notices}>
      {messages.map((message) => (
        <Notice key={message} message={message} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 0, flexShrink: 0 },
  notices: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
});
