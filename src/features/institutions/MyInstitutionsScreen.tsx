// Pantalla 22 · Mis instituciones (RF-59, CU-35). Choose the active institution (kept on the phone),
// join another one with its code (JoinInstitution) or register one (33).
// An institution where the person holds several roles shows one row per role: choosing one switches the view
// (docs/08_navegacion.md, Arranque).
// Visual reference: design/pantallas_png/22_Mis_instituciones.png
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { OptionRow } from '../../components/OptionRow';
import { TextLink } from '../../components/TextLink';
import type { Membership, MembershipRole, User } from '../../services/api/client';
import type { InstitutionPreview, JoinOutcome, JoinRole } from '../../services/api/onboarding';
import type { SignupChoice } from '../../services/signupChoiceStore';
import { colors, fonts, spacing } from '../../theme';
import { PendingList } from '../onboarding/PendingList';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { INSTITUTION_TYPE_LABELS, JoinInstitution } from './JoinInstitution';

export const ROLE_LABELS: Record<MembershipRole, string> = {
  student: 'Estudiante',
  teacher: 'Profesor',
  area_admin: 'Administrador de área',
  institution_admin: 'Administrador',
};

/** Widest scope first, like the start routing. */
const ROLE_ORDER: MembershipRole[] = ['institution_admin', 'area_admin', 'teacher', 'student'];

type InstitutionRow = {
  key: string;
  id: number;
  name: string;
  description: string;
  role: MembershipRole;
  /** The widest role of its institution: selected when no role was chosen. */
  widest: boolean;
  /** Only rows of an institution with several roles send their role. */
  sendsRole: boolean;
};

const rowDescription = (m: Membership) => {
  const parts = [ROLE_LABELS[m.role]];
  if (m.institutionType) parts.push(INSTITUTION_TYPE_LABELS[m.institutionType]);
  if (m.sectionCount != null) parts.push(`${m.sectionCount} ${m.sectionCount === 1 ? 'sección' : 'secciones'}`);
  return parts.join(' · ');
};

/** One row per active role of each institution, widest role first. */
function activeInstitutions(memberships: Membership[]): InstitutionRow[] {
  const byInstitution = new Map<number, Membership[]>();
  for (const m of memberships.filter((m) => m.status === 'active')) {
    const list = byInstitution.get(m.institutionId) ?? [];
    if (!list.some((other) => other.role === m.role)) byInstitution.set(m.institutionId, [...list, m]);
  }
  return [...byInstitution.values()].flatMap((list) =>
    [...list]
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
      .map((m, index) => ({
        key: `${m.institutionId}-${m.role}`,
        id: m.institutionId,
        name: m.institutionName,
        description: rowDescription(m),
        role: m.role,
        widest: index === 0,
        sendsRole: list.length > 1,
      })),
  );
}

type Props = {
  user: User;
  activeInstitutionId: number | null;
  /** Role chosen for the active institution, or null (its widest role is the selected row). */
  activeRole?: MembershipRole | null;
  signupChoice: SignupChoice | null;
  /** `role` is sent only for an institution where the person holds several roles. */
  onSelect: (institutionId: number, role?: MembershipRole) => Promise<void>;
  onPreviewInstitution: (code: string, role: JoinRole) => Promise<InstitutionPreview>;
  onJoinInstitution: (code: string, role: JoinRole) => Promise<JoinOutcome>;
  /** A 6-character code belongs to a section: screen 5 opens with it. */
  onSectionCode: (code: string) => void;
  onRegisterInstitution: () => void;
  /** Only while the person has no other screen to do it from (Ajustes y cuenta needs an active membership). */
  onSignOut?: () => void;
  onBack?: () => void;
};

export function MyInstitutionsScreen({
  user,
  activeInstitutionId,
  activeRole = null,
  signupChoice,
  onSelect,
  onPreviewInstitution,
  onJoinInstitution,
  onSectionCode,
  onRegisterInstitution,
  onSignOut,
  onBack,
}: Props) {
  const rows = activeInstitutions(user.memberships);
  // Without one chosen, the open one is where the application starts: the widest role, in its first institution (startRoute).
  const startRole = ROLE_ORDER.find((role) => rows.some((row) => row.role === role));
  const openId = rows.some((row) => row.id === activeInstitutionId)
    ? activeInstitutionId
    : rows.find((row) => row.role === startRole)?.id;
  const chosenRoleIsActive = rows.some((row) => row.id === openId && row.role === activeRole);
  const isSelected = (row: InstitutionRow) =>
    row.id === openId && (chosenRoleIsActive ? row.role === activeRole : row.widest);
  const pending = [
    ...user.memberships
      .filter((m) => m.status === 'pending')
      .map((m) => ({ key: `m-${m.institutionId}-${m.role}`, label: `${m.institutionName} · ${ROLE_LABELS[m.role]}` })),
    ...(user.enrollments ?? [])
      .filter((e) => e.status === 'pending')
      .map((e) => ({ key: `e-${e.sectionId}`, label: `${e.subjectName} · ${e.sectionName}` })),
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Mis instituciones" onBack={onBack} fontSize={28} />
        <Text style={styles.lead}>
          Tu repaso del día reúne las tarjetas de todas. Elige la institución activa para ver sus secciones, mazos y
          evaluaciones.
        </Text>

        {rows.length > 0 ? (
          <View accessibilityRole="radiogroup" accessibilityLabel="Institución activa" style={styles.rows}>
            {rows.map((row) => (
              <OptionRow
                key={row.key}
                title={row.name}
                description={row.description}
                selected={isSelected(row)}
                onPress={() => (row.sendsRole ? onSelect(row.id, row.role) : onSelect(row.id))}
              />
            ))}
          </View>
        ) : null}

        <PendingList items={pending} />

        <JoinInstitution
          initialRole={signupChoice === 'teacher' ? 'teacher' : 'student'}
          onPreview={onPreviewInstitution}
          onJoin={onJoinInstitution}
          onSectionCode={onSectionCode}
        />

        <View style={styles.footer}>
          <Button3D label="Registrar mi institución" tone="dark" onPress={onRegisterInstitution} />
          {onSignOut ? <TextLink label="Cerrar sesión" onPress={onSignOut} style={styles.center} /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 18 },
  lead: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.textSecondaryOnDark },
  rows: { gap: 10 },
  footer: { marginTop: 'auto', gap: 8 },
  center: { alignSelf: 'center' },
});
