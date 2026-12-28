// Who uses the deck screens pushed over the tabs: the role of the active view and its institution.
import { useKept } from '../auth/keptScope';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useActiveShell } from '../shell/useActiveShell';
import type { DeckRole } from './deckList';

export function useDeckScope(): { userId: number; institutionId: number; role: DeckRole } | null {
  const { user, activeInstitutionId } = useSession();
  const shell = useActiveShell();
  // Who is no longer in any institution has no shell: the screen keeps the role it had.
  const role: DeckRole = useKept(shell === 'teacher' || shell === 'student' ? shell : null) ?? 'student';
  const institutionId = useKept(user ? institutionForRole(user.memberships, role, activeInstitutionId) : null);
  return user && institutionId !== null ? { userId: user.id, institutionId, role } : null;
}
