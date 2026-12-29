// RF-45 with the real files of src/app/(app): the removed student is no longer in the list of Mi sección (25).
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { teacherApi } from '../../../services/api/teacher';
import { Text } from 'react-native';
import { header, performance, students } from '../__fixtures__/teacherFixtures';

import SectionPage from '../../../app/(app)/section/[sectionId]/index';
import StudentPage from '../../../app/(app)/section/[sectionId]/student/[studentId]';

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({ getFirstAsync: async () => null }) }));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
const mockSession = {
  user: { memberships: [{ institutionId: 7, role: 'teacher', status: 'active' }] },
  activeInstitutionId: 7,
  withAccess: (call: (token: string) => unknown) => call('tok'),
};
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

const pages = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  teacher: () => <Text>Panel</Text>,
  notifications: () => <Text>Avisos</Text>,
  'section/[sectionId]/index': SectionPage,
  'section/[sectionId]/student/[studentId]': StudentPage,
};

it('goes back to Mi sección without the removed student', async () => {
  let list = students;
  jest.spyOn(teacherApi, 'section').mockImplementation(async () => ({ section: header, students: list }));
  jest.spyOn(teacherApi, 'student').mockResolvedValue(performance);
  const removeStudent = jest.spyOn(teacherApi, 'removeStudent').mockImplementation(async (_t, _i, _s, id) => {
    list = list.filter((s) => s.studentId !== id);
  });
  const app = await renderRouter(pages, { initialUrl: '/section/1' });
  await fireEvent.press(await screen.findByText('Carla Rojas'));
  await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
  await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
  await act(async () => undefined);
  expect(removeStudent).toHaveBeenCalledWith('tok', 7, 1, 4);
  expect(app.getPathname()).toBe('/section/1');
  expect(await screen.findByText('Luis Pérez')).toBeTruthy();
  expect(screen.queryByText('Carla Rojas')).toBeNull();
});

// The button of the screen and the one of the phone.
it.each(['Volver', 'phone'])('going back (%s) while the student is removed goes back one screen only', async (how) => {
  jest.spyOn(teacherApi, 'section').mockResolvedValue({ section: header, students });
  jest.spyOn(teacherApi, 'student').mockResolvedValue(performance);
  let removed: () => void = () => undefined;
  jest.spyOn(teacherApi, 'removeStudent').mockImplementation(() => new Promise<void>((resolve) => (removed = resolve)));
  const app = await renderRouter(pages, { initialUrl: '/teacher' });
  await act(async () => router.push('/section/1'));
  await fireEvent.press(await screen.findByText('Carla Rojas'));
  await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
  await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
  await act(async () => {
    if (how === 'phone') router.back();
    else fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    // Before the screen is gone.
    if (how === 'Volver') removed();
  });
  await act(async () => removed());
  expect(app.getPathname()).toBe('/section/1');
});

it('Mi sección drops the student as soon as the removal ends, also when the teacher was already back there', async () => {
  let list = students;
  const section = jest.spyOn(teacherApi, 'section').mockImplementation(async () => ({ section: header, students: list }));
  jest.spyOn(teacherApi, 'student').mockResolvedValue(performance);
  let removed: () => void = () => undefined;
  jest.spyOn(teacherApi, 'removeStudent').mockImplementation(() => new Promise<void>((resolve) => (removed = resolve)));
  await renderRouter(pages, { initialUrl: '/section/1' });
  await fireEvent.press(await screen.findByText('Carla Rojas'));
  await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
  await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
  await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  await act(async () => undefined);
  expect(await screen.findByText('Carla Rojas')).toBeTruthy();
  section.mockClear();
  list = students.filter((s) => s.studentId !== 4);
  await act(async () => removed());
  expect(section).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Carla Rojas')).toBeNull();
  expect(screen.getByText('Luis Pérez')).toBeTruthy();
});

it('«Volver» still works when another screen was opened over the student while they were removed', async () => {
  jest.spyOn(teacherApi, 'section').mockResolvedValue({ section: header, students });
  jest.spyOn(teacherApi, 'student').mockResolvedValue(performance);
  let removed: () => void = () => undefined;
  jest.spyOn(teacherApi, 'removeStudent').mockImplementation(() => new Promise<void>((resolve) => (removed = resolve)));
  const app = await renderRouter(pages, { initialUrl: '/section/1' });
  await fireEvent.press(await screen.findByText('Carla Rojas'));
  await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
  await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
  await act(async () => router.push('/notifications'));
  await act(async () => removed());
  expect(app.getPathname()).toBe('/notifications');
  await act(async () => router.back());
  expect(app.getPathname()).toBe('/section/1/student/4');
  expect(screen.getByText('Carla Rojas ya no está en la sección.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  expect(app.getPathname()).toBe('/section/1');
});
