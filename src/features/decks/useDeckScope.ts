// Who uses the deck screens pushed over the tabs: the role of the active view and its institution.
import { useState } from 'react';
import { useKept } from '../auth/keptScope';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useActiveShell } from '../shell/useActiveShell';
import type { DeckRole } from './deckList';

export function useDeckScope(): { userId: number; institutionId: number | null; role: DeckRole } | null {
  const { user, activeInstitutionId } = useSession();
  const shell = useActiveShell();
  // Who is no longer in any institution has no shell: the screen keeps the role it had.
  const role: DeckRole = useKept(shell === 'teacher' || shell === 'student' ? shell : null) ?? 'student';
  const now = user ? institutionForRole(user.memberships, role, activeInstitutionId) : null;
  // Opened without an institution, it stays so: a section that lets them in meanwhile must not close what they are writing.
  const [isAlone] = useState(role === 'student' && now === null);
  const institutionId = useKept(isAlone ? null : now);
  return user && (isAlone || institutionId !== null) ? { userId: user.id, institutionId, role } : null;
}
