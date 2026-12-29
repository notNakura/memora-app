// Requests to join that nobody has confirmed yet, for screens 5 and 22.
import type { MembershipRole, User } from '../../services/api/client';

export const ROLE_LABELS: Record<MembershipRole, string> = {
  student: 'Estudiante',
  teacher: 'Profesor',
  area_admin: 'Administrador de área',
  institution_admin: 'Administrador',
};

export type PendingRequest = {
  key: string;
  label: string;
  /** Only the institution confirms it, not a teacher. */
  byInstitution: boolean;
};

/** Asking to join a section also asks to enter its institution as a student: that is one request, the one of the section. */
export function pendingRequests(user: Pick<User, 'memberships' | 'enrollments'>): PendingRequest[] {
  const sections = (user.enrollments ?? []).filter((e) => e.status === 'pending');
  const comesWithSection = (institutionId: number, role: MembershipRole) =>
    role === 'student' && sections.some((e) => e.institutionId === institutionId);
  return [
    ...user.memberships
      .filter((m) => m.status === 'pending' && !comesWithSection(m.institutionId, m.role))
      .map((m) => ({ key: `m-${m.institutionId}-${m.role}`, label: `${m.institutionName} · ${ROLE_LABELS[m.role]}`, byInstitution: true })),
    ...sections.map((e) => ({ key: `e-${e.sectionId}`, label: `${e.subjectName} · ${e.sectionName}`, byInstitution: false })),
  ];
}
