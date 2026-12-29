// A first step of Áreas (34) opens its form in Gestión académica (35), and the address does not open it again.
import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockUser = { id: 1, memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'institution_admin', status: 'active' }] };
const mockWithAccess = (call: (token: string) => unknown) => call('tok');
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1, withAccess: mockWithAccess }) }));
const mockRouter = { push: jest.fn(), setParams: jest.fn() };
let mockParams: { open?: string } = {};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams, useFocusEffect: () => undefined }));
jest.mock('../../notifications/NoticesButton', () => ({ NoticesButton: () => null }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

import { academicHref, AcademicRoute } from '../AcademicRoute';

const academic = { institutionName: 'UNERG', canManageTerms: true, areas: [{ areaId: 1, name: 'General' }], terms: [], pendingTeacherCount: 0 };
const answers: [RegExp, unknown][] = [
  [/teachers/, { teachers: [] }],
  [/subjects/, { subjects: [] }],
  [/sections/, { sections: [] }],
  [/academic/, { academic }],
];
jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
  const body = answers.find(([path]) => path.test(String(url)))?.[1];
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
});

const show = () =>
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <AcademicRoute role="institution_admin" />
    </SafeAreaProvider>,
  );

it('opens the form of the address once', async () => {
  mockParams = Object.fromEntries(new URLSearchParams(String(academicHref('term')).split('?')[1]));
  await show();
  expect(await screen.findByLabelText('Nombre del lapso')).toBeTruthy();
  expect(mockRouter.setParams).toHaveBeenCalledWith({ open: undefined });
});

it('an address it does not know opens nothing', async () => {
  mockParams = { open: 'otra' };
  await show();
  expect(await screen.findByRole('button', { name: 'Nueva sección' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
});
