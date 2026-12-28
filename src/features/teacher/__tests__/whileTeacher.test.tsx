// The person stops teaching in the institution while a screen with data of its students is open.
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';
import { teacherApi } from '../../../services/api/teacher';
import { teacherAssessmentsApi } from '../../../services/api/teacherAssessments';
import { grades } from '../../teacher-grades/__fixtures__/grades';
import { header, performance, students } from '../__fixtures__/teacherFixtures';
import { NO_LONGER_TEACHER } from '../whileTeacher';

import SectionPage from '../../../app/(app)/section/[sectionId]/index';
import StudentPage from '../../../app/(app)/section/[sectionId]/student/[studentId]';
import GradesPage from '../../../app/(app)/teacher-assessment/[assessmentId]/grades';

jest.setTimeout(20_000);
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({ getFirstAsync: async () => null }) }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('@react-native-community/datetimepicker', () => () => null);

const member = (institutionId: number, role = 'teacher', status = 'active') => ({ institutionId, role, status });
const HERE = member(7);
let mockMemberships = [HERE];
const mockScreens = new Set<() => void>();
const mockAccess = (call: (token: string) => unknown) => call('tok');
jest.mock('../../auth/session', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  const subscribe = (screen: () => void) => {
    mockScreens.add(screen);
    return () => mockScreens.delete(screen);
  };
  return {
    useSession: () => {
      const memberships = useSyncExternalStore(subscribe, () => mockMemberships);
      return { user: { id: 2, memberships }, activeInstitutionId: 7, withAccess: mockAccess };
    },
  };
});
/** What refreshUser does after a sync. */
const nowIn = (...memberships: typeof mockMemberships) =>
  act(async () => {
    mockMemberships = memberships;
    mockScreens.forEach((changed) => changed());
  });

const pages = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  teacher: () => <Text>Panel</Text>,
  'section/[sectionId]/index': SectionPage,
  'section/[sectionId]/student/[studentId]': StudentPage,
  'teacher-assessment/[assessmentId]/grades': GradesPage,
};
const press = async (name: string) => {
  await fireEvent.press(await screen.findByRole('button', { name }));
  await act(async () => undefined);
};

let student: jest.SpyInstance;
beforeEach(() => {
  mockMemberships = [HERE];
  jest.spyOn(teacherApi, 'section').mockResolvedValue({ section: header, students });
  student = jest.spyOn(teacherApi, 'student').mockResolvedValue(performance);
});
afterEach(() => jest.restoreAllMocks());

const LOST: [string, typeof mockMemberships][] = [
  ['removed', [member(7, 'teacher', 'removed')]],
  ['now a student there', [member(7, 'student')]],
  ['still a teacher of another one', [member(9)]],
];
it.each(LOST)('%s: the data of the students goes away, on every open screen, and they can go back', async (_case, memberships) => {
  const app = await renderRouter(pages, { initialUrl: '/teacher' });
  await act(async () => router.push('/section/1'));
  await fireEvent.press(await screen.findByText('Carla Rojas'));
  expect(await screen.findByText('Dominio general')).toBeTruthy();
  const asked = student.mock.calls.length;

  await nowIn(...memberships);
  expect(screen.getByText(NO_LONGER_TEACHER)).toBeTruthy();
  expect(screen.queryByText('Dominio general')).toBeNull();
  expect(screen.queryByText('Carla Rojas')).toBeNull();
  // Nor is the same student asked for in the other institution.
  expect(student).toHaveBeenCalledTimes(asked);

  await press('Volver');
  expect(app.getPathname()).toBe('/section/1');
  expect(screen.getByText(NO_LONGER_TEACHER)).toBeTruthy();
  expect(screen.queryByText('Carla Rojas')).toBeNull();
  await press('Volver');
  expect(app.getPathname()).toBe('/teacher');
});

it('the grades go away too, and are back if it was undone', async () => {
  jest.spyOn(teacherAssessmentsApi, 'grades').mockResolvedValue(grades());
  await renderRouter(pages, { initialUrl: '/teacher' });
  await act(async () => router.push('/teacher-assessment/40/grades'));
  const name = grades().students[0].name;
  expect((await screen.findAllByText(name)).length).toBeGreaterThan(0);
  await nowIn();
  expect(screen.getByText(NO_LONGER_TEACHER)).toBeTruthy();
  expect(screen.queryByText(name)).toBeNull();
  await nowIn(HERE);
  expect((await screen.findAllByText(name)).length).toBeGreaterThan(0);
});

it('another change of memberships leaves the open screen as it was', async () => {
  await renderRouter(pages, { initialUrl: '/section/1/student/4' });
  expect(await screen.findByText('Dominio general')).toBeTruthy();
  const asked = student.mock.calls.length;
  await nowIn(HERE, member(9));
  expect(screen.getByText('Dominio general')).toBeTruthy();
  expect(student).toHaveBeenCalledTimes(asked);
});
