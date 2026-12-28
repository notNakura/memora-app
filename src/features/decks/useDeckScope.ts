// Who uses the deck screens pushed over the tabs: the role of the active view and its institution.
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useActiveShell } from '../shell/useActiveShell';
import type { DeckRole } from './deckList';

export function useDeckScope(): { userId: number; institutionId: number; role: DeckRole } | null {
  const { user, activeInstitutionId } = useSession();
  const role: DeckRole = useActiveShell() === 'teacher' ? 'teacher' : 'student';
  const institutionId = user ? institutionForRole(user.memberships, role, activeInstitutionId) : null;
  return user && institutionId !== null ? { userId: user.id, institutionId, role } : null;
}
