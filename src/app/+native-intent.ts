import { invitationCode, isInvitation, keepInvitation } from '../services/invitation';

/** An invitation link (memora://u/<CODE>) has no screen: InvitationRunner opens Unirse a una sección (5) once the person is inside. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!isInvitation(path)) return path;
  const code = invitationCode(path);
  if (code) keepInvitation(code);
  // With the application open, it stays where it is.
  return initial ? '/' : null;
}
