import { useSession } from '../auth/session';
import { isOnTheirOwn } from '../auth/startRoute';
import { useActiveShell } from '../shell/useActiveShell';

/** The student's screens without an institution, for who is not a student in any: `isOpen` when they are the active view. */
export type StudyAlone = { isOpen: boolean; onOpen: () => void };

/** Undefined for a student: their own decks are already in the view of their institution. */
export function useStudyAlone(onOpened: () => void): StudyAlone | undefined {
  const { user, activeInstitutionId, activeRole, studyOnTheirOwn } = useSession();
  const isStudentShell = useActiveShell() === 'student';
  if (!user || user.memberships.some((m) => m.status === 'active' && m.role === 'student')) return undefined;
  return {
    isOpen: isStudentShell || isOnTheirOwn(activeInstitutionId, activeRole),
    onOpen: () => void studyOnTheirOwn().then(onOpened),
  };
}
