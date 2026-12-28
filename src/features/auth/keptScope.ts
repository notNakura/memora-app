// Memberships change while a screen is open (see refreshUser): what the person has open must not disappear under them.
import { useState } from 'react';
import type { MembershipRole } from '../../services/api/client';
import { useSession } from './session';
import { institutionForRole } from './startRoute';

/** The value, or the last one there was once it is null. */
export function useKept<T extends string | number>(value: T | null): T | null {
  const [kept, setKept] = useState(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
}

/**
 * Institution of a screen opened over the tabs. It follows the active institution, but stays in the one it had when the
 * person no longer has that role there (`left`). Null for who never had it.
 */
function useOpenedInstitution(role: MembershipRole): { institutionId: number | null; left: boolean } {
  const { user, activeInstitutionId } = useSession();
  const memberships = user?.memberships ?? [];
  const now = institutionForRole(memberships, role, activeInstitutionId);
  const [kept, setKept] = useState(now);
  const stillThere = memberships.some((m) => m.role === role && m.status === 'active' && m.institutionId === kept);
  const institutionId = kept === null || stillThere ? now : kept;
  if (institutionId !== kept) setKept(institutionId);
  return { institutionId, left: !!user && kept !== null && !stillThere };
}

/** What a student has open is theirs: they finish or leave by themselves, also after leaving the institution. */
export const useOpenedStudentInstitution = () => useOpenedInstitution('student').institutionId;

/** What a teacher has open is about their students: see whileTeacher, which stops showing it. */
export const useOpenedTeacherInstitution = () => useOpenedInstitution('teacher');
