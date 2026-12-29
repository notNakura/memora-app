// Tab layout of one role shell (docs/08_navegacion.md, Barras de navegación). Only the shell of the active view exists:
// any other one sends the person back to the start screen, which opens the right shell.
import { Redirect } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { BottomNav } from '../../components/BottomNav';
import { colors } from '../../theme';
import { usePendingCount } from '../assessments/pendingWork';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { SHELL_NAV_LABELS, SHELL_TABS, type ShellName, type ShellTab } from './shells';
import { useActiveShell } from './useActiveShell';

type BarProps = BottomTabBarProps & { shell: ShellName; items?: ShellTab[] };

function ShellTabBar({ shell, items = SHELL_TABS[shell], state, navigateToTab }: BarProps) {
  const current = state.routes[state.index]?.name;
  return (
    <BottomNav
      items={items}
      activeKey={current}
      accessibilityLabel={SHELL_NAV_LABELS[shell]}
      onSelect={(key) => {
        const route = state.routes.find((r) => r.name === key);
        if (route && route.name !== current) navigateToTab(route.key);
      }}
    />
  );
}

/** The one of the student says in Evaluar how much is pending there. */
function StudentTabBar(props: BottomTabBarProps) {
  const { user, activeInstitutionId } = useSession();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || institutionId === null) return <ShellTabBar shell="student" {...props} />;
  return <CountingTabBar key={institutionId} userId={user.id} institutionId={institutionId} {...props} />;
}

function CountingTabBar({ userId, institutionId, ...props }: BottomTabBarProps & { userId: number; institutionId: number }) {
  const pending = usePendingCount(userId, institutionId);
  const items = SHELL_TABS.student.map((tab) => (tab.key === 'assess' ? { ...tab, pending } : tab));
  return <ShellTabBar shell="student" items={items} {...props} />;
}

export function ShellTabs({ shell }: { shell: ShellName }) {
  const active = useActiveShell();
  if (active !== shell) return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.appBackground } }}
      tabBar={(props) => (shell === 'student' ? <StudentTabBar {...props} /> : <ShellTabBar shell={shell} {...props} />)}
    >
      {SHELL_TABS[shell].map((tab) => (
        <Tabs.Screen key={tab.key} name={tab.key} options={{ title: tab.label }} />
      ))}
    </Tabs>
  );
}
