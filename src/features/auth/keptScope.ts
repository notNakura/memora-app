// Memberships change while a screen is open (see refreshUser): what the person has open must not disappear under them.
import { useState } from 'react';
import { useSession } from './session';
import { institutionForRole } from './startRoute';

/** The value, or the last one there was once it is null. */
export function useKept<T extends string | number>(value: T | null): T | null {
  const [kept, setKept] = useState(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
}

/**
 * Institution of a student screen opened over the tabs. It follows the active institution, but stays in the one it
 * had when the person is no longer a student there: they finish or leave by themselves. Null for who never was one.
 */
export function useOpenedStudentInstitution(): number | null {
  const { user, activeInstitutionId } = useSession();
  const memberships = user?.memberships ?? [];
  const now = institutionForRole(memberships, 'student', activeInstitutionId);
  const [kept, setKept] = useState(now);
  const stillThere = memberships.some((m) => m.role === 'student' && m.status === 'active' && m.institutionId === kept);
  const institutionId = kept === null || stillThere ? now : kept;
  if (institutionId !== kept) setKept(institutionId);
  return institutionId;
}
