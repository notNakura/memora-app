// Admin screens (34, 36, 37) connected to the session: the active institution where the person is an
// active admin, and the admin API bound to it with the session's withAccess.
import { useRouter, type Href } from 'expo-router';
import { useMemo } from 'react';
import type { User } from '../../services/api/client';
import { academicHref } from '../academic/AcademicRoute';
import { useSession } from '../auth/session';
import { NoticesButton } from '../notifications/NoticesButton';
import { ShellPlaceholder } from '../shell/ShellPlaceholder';
import { useVisits } from '../shell/useVisits';
import { bindAdminService } from './adminService';
import { AreasScreen } from './AreasScreen';
import { ModerationScreen } from './ModerationScreen';
import { UsersScreen } from './UsersScreen';

type AdminContext = { institutionId: number; institutionName: string; institutionAdmin: boolean };

/** The active institution when the person administers it; otherwise the first one they administer. */
export function adminInstitution(user: User, activeInstitutionId: number | null): AdminContext | null {
  const admin = user.memberships.filter(
    (m) => m.status === 'active' && (m.role === 'institution_admin' || m.role === 'area_admin'),
  );
  const pick =
    admin.find((m) => m.institutionId === activeInstitutionId && m.role === 'institution_admin') ??
    admin.find((m) => m.institutionId === activeInstitutionId) ??
    admin.find((m) => m.role === 'institution_admin') ??
    admin[0];
  if (!pick) return null;
  return {
    institutionId: pick.institutionId,
    institutionName: pick.institutionName,
    institutionAdmin: admin.some((m) => m.institutionId === pick.institutionId && m.role === 'institution_admin'),
  };
}

/**
 * The tabs stay mounted when the person changes the active institution: each screen needs a key with it, so nothing written
 * or reviewed for one is sent to the other.
 */
function useAdmin() {
  const { user, activeInstitutionId, withAccess } = useSession();
  const context = user ? adminInstitution(user, activeInstitutionId) : null;
  const institutionId = context?.institutionId ?? null;
  const visits = useVisits();
  const service = useMemo(
    () => (institutionId === null ? null : bindAdminService(withAccess, institutionId)),
    [withAccess, institutionId],
  );
  return { context, service, visits };
}

const NotAdmin = ({ title, screen }: { title: string; screen: number }) => (
  <ShellPlaceholder title={title} screens={[screen]} />
);

const USERS = '/admin/users' as Href;

/** Áreas y administradores (34). */
export function AreasRoute() {
  const router = useRouter();
  const { context, service, visits } = useAdmin();
  if (!context || !service || !context.institutionAdmin) return <NotAdmin title="Áreas y administradores" screen={34} />;
  return (
    <AreasScreen
      key={context.institutionId}
      institutionName={context.institutionName}
      service={service}
      visits={visits}
      action={<NoticesButton />}
      onOpenStep={(target) => router.navigate(target === 'users' ? USERS : academicHref(target))}
    />
  );
}

/** Usuarios (36); an area admin only sees the requests of its areas. */
export function UsersRoute() {
  const { context, service, visits } = useAdmin();
  if (!context || !service) return <NotAdmin title="Usuarios" screen={36} />;
  return (
    <UsersScreen
      key={context.institutionId}
      institutionName={context.institutionName}
      service={service}
      visits={visits}
      canManageMembers={context.institutionAdmin}
    />
  );
}

/** Moderación y bitácora (37). */
export function ModerationRoute() {
  const { context, service, visits } = useAdmin();
  if (!context || !service || !context.institutionAdmin) return <NotAdmin title="Moderación y bitácora" screen={37} />;
  return <ModerationScreen key={context.institutionId} institutionName={context.institutionName} service={service} visits={visits} />;
}
