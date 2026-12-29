import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SHELL_TABS } from '../../features/shell/shells';
import { BottomNav, largeLayout, sideInset, studentNavItems } from '../BottomNav';
import { ProfileIcon } from '../icons';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const renderNav = (props: Partial<Parameters<typeof BottomNav>[0]> = {}) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <BottomNav activeKey="today" onSelect={jest.fn()} {...props} />
    </SafeAreaProvider>,
  );

describe('BottomNav', () => {
  it('keeps the student tabs and the default bar name', async () => {
    await renderNav();
    expect(screen.getByLabelText('Navegación principal').props.accessibilityRole).toBe('tablist');
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(studentNavItems.map((i) => i.label));
  });

  it('tells with a number, also to a screen reader, what is pending in a tab', async () => {
    const withPending = (pending: number) => studentNavItems.map((item) => (item.key === 'assess' ? { ...item, pending } : item));
    await renderNav({ items: withPending(2) });
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Hoy', 'Mazos', 'Evaluar, 2 pendientes', 'Perfil']);
    expect(screen.getByText('2', { includeHiddenElements: true })).toBeTruthy();
    await screen.unmount();
    await renderNav({ items: withPending(0) });
    expect(screen.getByRole('tab', { name: 'Evaluar' })).toBeTruthy();
    expect(screen.queryByText('0', { includeHiddenElements: true })).toBeNull();
  });

  it('accepts another set of tabs and another bar name', async () => {
    const onSelect = jest.fn();
    const items = [
      { key: 'index', label: 'Resumen', Icon: ProfileIcon },
      { key: 'profile', label: 'Perfil', Icon: ProfileIcon },
    ];
    await renderNav({ items, activeKey: 'profile', onSelect, accessibilityLabel: 'Navegación docente' });
    expect(screen.getByLabelText('Navegación docente')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Perfil' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Resumen' })).not.toBeSelected();
    await fireEvent.press(screen.getByRole('tab', { name: 'Resumen' }));
    expect(onSelect).toHaveBeenCalledWith('index');
  });

  it('lets labels grow with the font size (no fixed bar height, wrapped labels)', async () => {
    await renderNav();
    const bar = screen.getByLabelText('Navegación principal');
    const style = Object.assign({}, ...[bar.props.style].flat(3).filter(Boolean));
    expect(style.height).toBeUndefined();
    expect(style.minHeight).toBe(68);
    for (const tab of screen.getAllByRole('tab')) {
      const tabStyle = Object.assign({}, ...[tab.props.style].flat(3).filter(Boolean));
      expect(tabStyle.minHeight).toBeGreaterThanOrEqual(44);
    }
  });

  it('with a large letter the number goes next to the icon, without covering it nor the tab above', async () => {
    const window = { width: 360, height: 800, scale: 2, fontScale: 2 };
    const initial = Dimensions.get('window');
    await act(async () => Dimensions.set({ window }));
    await renderNav({ items: studentNavItems.map((item) => (item.key === 'assess' ? { ...item, pending: 2 } : item)) });
    const { left, bottom } = StyleSheet.flatten(screen.getByTestId('nav-badge', { includeHiddenElements: true }).props.style);
    // The icon is 22 wide.
    expect(left).toBeGreaterThanOrEqual(22);
    expect(bottom).toBeLessThanOrEqual(0);
    await act(async () => Dimensions.set({ window: initial }));
  });

  it('with the letter at 200 % the admin tabs take two rows, whole and without floating over the screen', async () => {
    const window = { width: 390, height: 844, scale: 2, fontScale: 2 };
    const initial = Dimensions.get('window');
    await act(async () => Dimensions.set({ window }));
    await renderNav({ items: SHELL_TABS.admin, activeKey: 'index' });
    const label = screen.getByText('Gestión académica');
    expect(label.props.numberOfLines).toBeUndefined();
    expect(label.props.maxFontSizeMultiplier).toBeGreaterThan(1.8);
    const bar = StyleSheet.flatten(screen.getByLabelText('Navegación principal').props.style);
    expect([bar.position, bar.flexWrap]).toEqual(['relative', 'wrap']);
    await act(async () => Dimensions.set({ window: initial }));
  });

  it('takes the margins of a narrow phone when a word needs them', () => {
    const labels = (shell: keyof typeof SHELL_TABS) => SHELL_TABS[shell].map((t) => t.label);
    expect(sideInset(labels('admin'), 390)).toBe(20);
    expect(sideInset(labels('admin'), 360)).toBe(8);
    for (const shell of ['student', 'teacher', 'areaAdmin'] as const) expect(sideInset(labels(shell), 360)).toBe(20);
  });

  it('keeps one row with the usual letter, also in a narrow phone, and while the words fit', () => {
    const admin = SHELL_TABS.admin.map((t) => t.label);
    expect(largeLayout(admin, 390, 1)).toBeNull();
    expect(largeLayout(admin, 360, 1)).toBeNull();
    expect(largeLayout(['Hoy', 'Mazos', 'Evaluar', 'Perfil'], 390, 1.5)).toBeNull();
    expect(largeLayout(admin, 390, 2)?.columns).toBe(3);
    // Only two tabs, but a tab does not grow past its maximum: "académica" no longer fits in it.
    const areaAdmin = SHELL_TABS.areaAdmin.map((t) => t.label);
    expect(largeLayout(areaAdmin, 390, 1)).toBeNull();
    expect(largeLayout(areaAdmin, 390, 1.7)?.columns).toBe(1);
    expect(largeLayout(areaAdmin, 390, 2)?.maxScale).toBeGreaterThan(2);
  });
});
