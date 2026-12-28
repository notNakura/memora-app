// From Panel docente (24) to a decision and back, with the real files of src/app/(app): the list and the counter must
// not keep what they showed before.
import { Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { teacherApi } from '../../../services/api/teacher';
import { pendingDeck, summary, teacherCard } from '../__fixtures__/teacherFixtures';

import EndorsementsPage from '../../../app/(app)/section/[sectionId]/endorsements/index';
import ReviewDeckPage from '../../../app/(app)/section/[sectionId]/endorsements/[deckId]';
import TeacherSummary from '../../../app/(app)/teacher/index';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
const mockSession = {
  user: { firstNames: 'María', lastNames: 'Hernández', memberships: [{ institutionId: 7, role: 'teacher', status: 'active' }] },
  activeInstitutionId: 7,
  withAccess: (call: (token: string) => unknown) => call('tok'),
};
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

it('a decided deck leaves the list and the counter of the Panel', async () => {
  let pending = [pendingDeck(8), pendingDeck(9, { name: 'Claves' })];
  jest.spyOn(teacherApi, 'sections').mockImplementation(async () => ({
    sections: [summary({ sectionId: 1, pendingEndorsementCount: 0 }), summary({ sectionId: 2, sectionName: 'Sección 2', pendingEndorsementCount: pending.length })],
  }));
  const endorsements = jest.spyOn(teacherApi, 'endorsements').mockImplementation(async () => ({ endorsements: pending }));
  jest.spyOn(teacherApi, 'deckCards').mockResolvedValue({ cards: [teacherCard(1)], nextAfter: null });
  jest.spyOn(teacherApi, 'decideEndorsement').mockImplementation(async () => {
    pending = pending.filter((p) => p.deck.deckId !== 8);
  });
  const press = async (name: string | RegExp) => {
    await fireEvent.press(await screen.findByRole('button', { name }));
    await act(async () => undefined);
  };

  const router = await renderRouter(
    {
      _layout: () => <Stack screenOptions={{ headerShown: false }} />,
      teacher: TeacherSummary,
      'section/[sectionId]/endorsements/index': EndorsementsPage,
      'section/[sectionId]/endorsements/[deckId]': ReviewDeckPage,
    },
    { initialUrl: '/teacher' },
  );
  await fireEvent.press(await screen.findByText('Sección 2'));
  expect(screen.getByText('2 mazos de estudiantes')).toBeTruthy();
  await press('Revisar');
  expect(router.getPathname()).toBe('/section/2/endorsements');
  expect(endorsements).toHaveBeenCalledWith('tok', 7, 2);
  await press(/^Normalización/);
  await press('Avalar');
  await press('Volver a la lista');
  expect(await screen.findByRole('button', { name: /^Claves/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Normalización/ })).toBeNull();
  await press('Volver');
  expect(router.getPathname()).toBe('/teacher');
  expect(await screen.findByText('1 mazo de estudiantes')).toBeTruthy();
});
