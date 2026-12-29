// From Panel docente (24) to a decision and back, with the real files of src/app/(app): the list and the counter must
// not keep what they showed before.
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { teacherApi } from '../../../services/api/teacher';
import { pendingDeck, summary, teacherCard } from '../__fixtures__/teacherFixtures';

import EndorsementsPage from '../../../app/(app)/section/[sectionId]/endorsements/index';
import ReviewDeckPage from '../../../app/(app)/section/[sectionId]/endorsements/[deckId]';
import TeacherSummary from '../../../app/(app)/teacher/index';
import { OUTDATED, OUTDATED_ENDORSEMENTS } from '../parts';

// The bell counts nothing here.
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({ getFirstAsync: async () => null }) }));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
const mockSession = {
  user: { firstNames: 'María', lastNames: 'Hernández', memberships: [{ institutionId: 7, role: 'teacher', status: 'active' }] },
  activeInstitutionId: 7,
  withAccess: (call: (token: string) => unknown) => call('tok'),
};
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

const pages = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  teacher: TeacherSummary,
  'section/[sectionId]/endorsements/index': EndorsementsPage,
  'section/[sectionId]/endorsements/[deckId]': ReviewDeckPage,
};
const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }));
  await act(async () => undefined);
};
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
afterEach(() => jest.restoreAllMocks());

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
  const app = await renderRouter(pages, { initialUrl: '/teacher' });
  await fireEvent.press(await screen.findByText('Sección 2'));
  expect(screen.getByText('2 mazos de estudiantes')).toBeTruthy();
  await press('Revisar');
  expect(app.getPathname()).toBe('/section/2/endorsements');
  expect(endorsements).toHaveBeenCalledWith('tok', 7, 2);
  await press(/^Normalización/);
  await press('Avalar');
  await press('Sí, avalar mazo');
  await press('Volver a la lista');
  expect(await screen.findByRole('button', { name: /^Claves/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Normalización/ })).toBeNull();
  await press('Volver');
  expect(app.getPathname()).toBe('/teacher');
  expect(await screen.findByText('1 mazo de estudiantes')).toBeTruthy();
});

it('says that the list and the Panel may be old when the connection drops right after deciding', async () => {
  let online = true;
  let pending = [pendingDeck(8)];
  const answer = <T,>(data: () => T) => async () => {
    if (!online) throw offline();
    return data();
  };
  jest.spyOn(teacherApi, 'sections').mockImplementation(answer(() => ({ sections: [summary({ sectionId: 2, pendingEndorsementCount: pending.length })] })));
  jest.spyOn(teacherApi, 'endorsements').mockImplementation(answer(() => ({ endorsements: pending })));
  jest.spyOn(teacherApi, 'deckCards').mockResolvedValue({ cards: [teacherCard(1)], nextAfter: null });
  jest.spyOn(teacherApi, 'decideEndorsement').mockImplementation(async () => {
    pending = [];
    online = false;
  });
  const inList = `${OUTDATED_ENDORSEMENTS} ${NETWORK_ERROR_MESSAGE}`;
  // The person may also come back to the Panel from another screen: it does not talk about deciding on a deck.
  const warning = `${OUTDATED} ${NETWORK_ERROR_MESSAGE}`;
  expect(OUTDATED).not.toMatch(/mazo/);
  const app = await renderRouter(pages, { initialUrl: '/teacher' });
  await press('Revisar');
  expect(screen.queryByText(warning)).toBeNull();
  await press(/^Normalización/);
  await press('Avalar');
  await press('Sí, avalar mazo');
  await press('Volver a la lista');
  expect(await screen.findByText(inList)).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Normalización/ })).toBeTruthy();
  await press('Volver');
  expect(app.getPathname()).toBe('/teacher');
  expect(await screen.findByText(warning)).toBeTruthy();
  online = true;
  await press('Actualizar');
  expect(await screen.findByRole('button', { name: 'Nueva evaluación' })).toBeTruthy();
  expect(screen.queryByText(warning)).toBeNull();
  expect(screen.queryByText('1 mazo de estudiantes')).toBeNull();
});

it('the Panel drops the sections of the previous institution, also when the new ones cannot be loaded', async () => {
  const before = mockSession.activeInstitutionId;
  mockSession.user.memberships.push({ institutionId: 9, role: 'teacher', status: 'active' });
  jest.spyOn(teacherApi, 'sections').mockImplementation(async (_token, institutionId) => {
    if (institutionId === 9) throw offline();
    return { sections: [summary()] };
  });
  try {
    await renderRouter(pages, { initialUrl: '/teacher' });
    expect(await screen.findByText('Sección 1')).toBeTruthy();
    mockSession.activeInstitutionId = 9;
    await act(async () => router.setParams({ again: '1' }));
    expect(await screen.findByText(NETWORK_ERROR_MESSAGE)).toBeTruthy();
    expect(screen.queryByText('Sección 1')).toBeNull();
  } finally {
    mockSession.activeInstitutionId = before;
    mockSession.user.memberships.pop();
  }
});
