// Mounted once inside the session: opens the invitation link that was touched (RF-04, CU-04), with its code already written.
import { type Href, usePathname, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { forgetInvitation, recoverInvitation, usePendingInvitation } from '../../services/invitation';
import { useSession } from '../auth/session';
import { appStartRoute } from '../auth/startRoute';
import { shellFor } from '../shell/shells';
import { useLeaveFirst } from '../shell/useLeaveFirst';

const JOIN_SECTION = '/join-section';

export function InvitationRunner() {
  const code = usePendingInvitation();
  const { user, signupChoice, activeInstitutionId, activeRole } = useSession();
  const router = useRouter();
  const path = usePathname();
  const isInside = (useSegments() as string[])[0] === '(app)';
  const [leaveFirst, question] = useLeaveFirst('Ver la sección');

  useEffect(() => void recoverInvitation(), []);

  const start = user ? appStartRoute(user, signupChoice, activeInstitutionId, activeRole) : null;
  // After the guide, and past the first screen when it redirects to the tabs of a role.
  const isReady = isInside && start !== null && start.name !== 'guide' && (path !== '/' || shellFor(start) === null);
  useEffect(() => {
    if (!code || !isReady) return;
    forgetInvitation();
    const href = `${JOIN_SECTION}?code=${code}` as Href;
    leaveFirst(() => (path === JOIN_SECTION ? router.replace(href) : router.push(href)));
  }, [code, isReady, path, router, leaveFirst]);

  return question;
}
