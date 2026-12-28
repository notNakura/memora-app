// Mounted once inside the session: keeps the daily reminders up to date and opens what the person touches (RF-51, CU-30).
import { type Href, usePathname, useRouter, useSegments } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { preferencesOf } from '../profile/preferences';
import { inProgress, useCurrentInProgress } from '../shell/inProgress';
import { forgetTouched, onArrival, onPermissionAsked, useTouched } from './device';
import { updateReminders } from './schedule';
import { hasSomethingDue, type Person, TODAY_PATH } from './upcoming';

/** In a review, a practice, the plan, an assessment, the Reto de dominio or whatever else says it is in progress: nothing interrupts it. */
const isBusy = (path: string) => inProgress() !== null || /^\/(review|practice|reinforcement|attempt)(\/|$)/.test(path);

export function ReminderRunner() {
  const db: SyncDatabase = useSQLiteContext();
  const { status, user, ended } = useSession();
  const path = usePathname();
  const pathNow = useRef(path);
  pathNow.current = path;

  const userId = user?.id ?? null;
  const { notificationsEnabled, reminderTime } = user ? preferencesOf(user) : { notificationsEnabled: false, reminderTime: '' };
  const institutions = (user?.memberships ?? []).filter((m) => m.role === 'student' && m.status === 'active').map((m) => m.institutionId).join(',');
  const person = useMemo<Person | null>(
    () => (userId !== null && notificationsEnabled && institutions ? { userId, institutionIds: institutions.split(',').map(Number), time: reminderTime } : null),
    [userId, notificationsEnabled, institutions, reminderTime],
  );

  const isInProgress = useCurrentInProgress() !== null;
  /** Something asked for them during an assessment, which syncs after each answer: they wait until it is left. */
  const waiting = useRef(false);

  // Not after each card: leaving a review syncs, and leaving the application also counts what was done in between.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (status !== 'signedIn') {
      // Only when the person signs out. Opening without a connection, or with a session that expired, looks like being
      // signed out too, and then their reminders go on.
      if (wasSignedIn.current && status === 'signedOut' && ended === null) void updateReminders({ db, person: null });
      wasSignedIn.current = false;
      return;
    }
    wasSignedIn.current = true;
    const update = () => {
      waiting.current = inProgress() !== null;
      if (!waiting.current) void updateReminders({ db, person });
    };
    // Another person, or another time: this one never waits.
    void updateReminders({ db, person });
    const stopSync = onSyncFinished(update);
    const stopAsked = onPermissionAsked(update);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' || state === 'background') update();
    });
    return () => {
      stopSync();
      stopAsked();
      subscription.remove();
    };
  }, [db, status, ended, person]);

  useEffect(() => {
    if (isInProgress || !waiting.current) return;
    waiting.current = false;
    if (status === 'signedIn') void updateReminders({ db, person });
  }, [isInProgress, db, status, person]);

  useEffect(
    () => onArrival(async () => person !== null && !isBusy(pathNow.current) && hasSomethingDue(db, person, new Date())),
    [db, person],
  );

  return <OpenTouched path={path} />;
}

/** Waits until the person is inside, which may be after signing in again, and past the first screen, which redirects. */
function OpenTouched({ path }: { path: string }) {
  const touched = useTouched();
  const router = useRouter();
  const isInside = (useSegments() as string[])[0] === '(app)' && path !== '/';
  const { user, activeInstitutionId, activeRole, setActiveInstitution } = useSession();
  const current = useCurrentInProgress();
  /** Opens what was touched, once the person agrees to leave what is in progress. */
  const [asked, setAsked] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!touched || !user || !isInside) return;
    forgetTouched();
    const institutionId = institutionForRole(user.memberships, 'student', touched.institutionId ?? activeInstitutionId);
    // Of another account, or of an institution the person is no longer in.
    if (touched.userId !== user.id || institutionId === null || (touched.institutionId ?? institutionId) !== institutionId) return;
    const open = async () => {
      if (institutionId !== activeInstitutionId || activeRole !== 'student') await setActiveInstitution(institutionId, 'student');
      if (touched.path.startsWith(TODAY_PATH)) router.dismissTo(touched.path as Href);
      else if (touched.path !== path) router.push(touched.path as Href);
    };
    const what = inProgress();
    if (!what) return void open();
    what.onAsk?.();
    setAsked(() => () => void open());
  }, [touched, user, isInside, path, router, activeInstitutionId, activeRole, setActiveInstitution]);
  // It ended while it was asking, for example because the time ran out: there is nothing left to ask.
  useEffect(() => {
    if (!current) setAsked(null);
  }, [current]);

  if (!current || !asked) return null;
  const stay = () => setAsked(null);
  const leave = () => {
    stay();
    asked();
  };
  return (
    <Sheet visible title={current.title} onClose={stay}>
      <Text style={typography.body}>{current.text}</Text>
      <Button3D label={current.stay} onPress={stay} />
      <Button3D label="Ir a mi repaso" size="secondary" tone="dark" onPress={leave} />
    </Sheet>
  );
}
