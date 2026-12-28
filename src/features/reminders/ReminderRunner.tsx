// Mounted once inside the session: keeps the daily reminders up to date and opens what the person touches (RF-51, CU-30).
import { type Href, usePathname, useRouter, useSegments } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { preferencesOf } from '../profile/preferences';
import { forgetTouched, onArrival, onPermissionAsked, useTouched } from './device';
import { updateReminders } from './schedule';
import { hasSomethingDue, type Person, TODAY_PATH } from './upcoming';

/** In a review, the plan or an assessment: nothing interrupts it. */
const isBusy = (path: string) => /^\/(review|reinforcement|attempt)(\/|$)/.test(path);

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
    const update = () => void updateReminders({ db, person });
    update();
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

  useEffect(
    () => onArrival(async () => person !== null && !isBusy(pathNow.current) && hasSomethingDue(db, person, new Date())),
    [db, person],
  );

  useOpenTouched(path);
  return null;
}

/** Waits until the person is inside, which may be after signing in again, and past the first screen, which redirects. */
function useOpenTouched(path: string) {
  const touched = useTouched();
  const router = useRouter();
  const isInside = (useSegments() as string[])[0] === '(app)' && path !== '/';
  const { user, activeInstitutionId, activeRole, setActiveInstitution } = useSession();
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
    void open();
  }, [touched, user, isInside, path, router, activeInstitutionId, activeRole, setActiveInstitution]);
}
