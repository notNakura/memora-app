// Avisos (7) connected to the session, the local database and Expo Router.
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, authApi, type User } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useProfileUser } from '../profile/profileActions';
import type { ShellName } from '../shell/shells';
import { useActiveShell } from '../shell/useActiveShell';
import { useInstitutionData } from '../shell/useInstitutionData';
import { type Destination, destinationOf, type View } from './destinations';
import { markRead, type NoticeItem, readNotices } from './notices';
import { NoticesScreen } from './NoticesScreen';

const NOT_OPENED = 'No pudimos abrir este aviso. Intenta de nuevo.';
const NEEDS_CONNECTION = 'Tu acceso cambió hace poco. Conéctate a internet e intenta de nuevo para abrir este aviso.';
const NO_ACCESS = 'Ya no tienes acceso a esta pantalla.';

const SHELL_OF: Record<View['role'], ShellName> = { student: 'student', teacher: 'teacher', area_admin: 'areaAdmin', institution_admin: 'admin' };

export function NoticesRoute() {
  const user = useProfileUser();
  const { activeInstitutionId } = useSession();
  const active = user?.memberships.filter((m) => m.status === 'active') ?? [];
  const current = active.find((m) => m.institutionId === activeInstitutionId) ?? active[0];
  if (!user) return null;
  return <Notices key={user.id} user={user} institutionId={current?.institutionId ?? null} />;
}

/** `institutionId` only tells whether the first download is done: the notices are those of every institution. */
function Notices({ user, institutionId }: { user: User; institutionId: number | null }) {
  const db: SyncDatabase = useSQLiteContext();
  const router = useRouter();
  const openView = useOpenView(user);
  const [explained, setExplained] = useState<{ id: number; message: string } | null>(null);
  const read = useCallback(async (database: SyncDatabase) => ({ notices: await readNotices(database, user.id) }), [user.id]);
  const { state, retry, reload } = useInstitutionData({ userId: user.id, institutionId, read, notRead: 'No pudimos leer tus avisos. Intenta de nuevo.' });
  // Brings the ones created since the last sync.
  useEffect(() => void requestSync(), []);

  // One at a time: nothing else opens until this screen is in front again.
  const opening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      opening.current = false;
    }, []),
  );

  const open = async (notice: NoticeItem) => {
    if (opening.current) return;
    opening.current = true;
    setExplained(null);
    let refused: string | null;
    try {
      await markRead(db, user.id, notice.id);
      refused = await openView(db, notice);
    } catch {
      refused = NOT_OPENED;
    }
    if (refused === null && notice.link !== null) return;
    opening.current = false;
    if (refused !== null) setExplained({ id: notice.id, message: refused });
    await reload();
  };

  return (
    <NoticesScreen
      state={state}
      sex={user.sex}
      onRetry={() => void retry()}
      onOpen={(notice) => void open(notice)}
      onMarkAll={() => void markRead(db, user.id).then(reload, reload)}
      explained={explained}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/' as Href))}
    />
  );
}

const holds = (user: User, { institutionId, role }: View) =>
  user.memberships.some((m) => m.institutionId === institutionId && m.role === role && m.status === 'active');

/** Opens what a notice links to, in its institution and with the role it needs. Returns why not, or null. */
function useOpenView(user: User) {
  const router = useRouter();
  const { activeInstitutionId, setActiveInstitution, withAccess, applyUser } = useSession();
  const shell = useActiveShell();

  /** The sync already knows a membership the session does not (a request just approved): asks for the user again. */
  const refreshAccess = async (view: View): Promise<string | null> => {
    try {
      const { user: fresh } = await withDeadline(withAccess((token) => authApi.me(token)));
      await applyUser(fresh);
      return holds(fresh, view) ? null : NO_ACCESS;
    } catch (err) {
      return err instanceof ApiError && err.code !== 'NETWORK' ? err.message : NEEDS_CONNECTION;
    }
  };

  return async (db: SyncDatabase, notice: NoticeItem): Promise<string | null> => {
    const role = (Object.keys(SHELL_OF) as View['role'][]).find((r) => SHELL_OF[r] === shell);
    const institutionId = role ? institutionForRole(user.memberships, role, activeInstitutionId) : null;
    const current = role && institutionId !== null ? { institutionId, role } : null;
    const isAlone = role === 'student' && institutionId === null;
    const destination: Destination | null = await destinationOf(db, { userId: user.id, notice, current, isAlone });
    if (destination === null) return null;
    if ('refused' in destination) return destination.refused;
    const { href, view, isTab } = destination;
    if (view) {
      const refused = holds(user, view) ? null : await refreshAccess(view);
      if (refused !== null) return refused;
      if (view.institutionId !== current?.institutionId || view.role !== current.role) await setActiveInstitution(view.institutionId, view.role);
    }
    if (isTab) router.dismissTo(href);
    else router.push(href);
    return null;
  };
}
