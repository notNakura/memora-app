// A deck screen that is open keeps its institution and role when the person is removed from it.
import { renderHook } from '@testing-library/react-native';

const member = (institutionId: number, role: string) => ({ institutionId, institutionName: 'UNERG', role, status: 'active', areaId: null });
let mockSession: object;
const session = (memberships: object[], activeInstitutionId = 1) => ({
  user: { id: 3, onboarded: true, memberships },
  signupChoice: null,
  activeInstitutionId,
  activeRole: null,
});
let mockShell: string | null;
jest.mock('expo-secure-store', () => ({}));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));
jest.mock('../../shell/useActiveShell', () => ({ useActiveShell: () => mockShell }));

import { useDeckScope } from '../useDeckScope';

it.each(['student', 'teacher'])('a %s removed from their only institution keeps the open deck', async (role) => {
  mockShell = role;
  mockSession = session([member(1, role)]);
  const { result, rerender } = await renderHook(() => useDeckScope());
  const opened = { userId: 3, institutionId: 1, role };
  expect(result.current).toEqual(opened);
  mockShell = null;
  mockSession = session([]);
  await rerender({});
  expect(result.current).toEqual(opened);
});

it('follows the active institution, and is null for a teacher who has none', async () => {
  mockShell = 'student';
  mockSession = session([member(1, 'student'), member(2, 'student')]);
  const { result, rerender, unmount } = await renderHook(() => useDeckScope());
  mockSession = session([member(1, 'student'), member(2, 'student')], 2);
  await rerender({});
  expect(result.current?.institutionId).toBe(2);
  await unmount();
  mockShell = 'teacher';
  mockSession = session([]);
  expect((await renderHook(() => useDeckScope())).result.current).toBeNull();
});

it('who opened it without an institution keeps what they are writing as their own when a section lets them in', async () => {
  mockShell = 'student';
  mockSession = session([]);
  const { result, rerender } = await renderHook(() => useDeckScope());
  const alone = { userId: 3, institutionId: null, role: 'student' };
  expect(result.current).toEqual(alone);
  mockSession = session([member(1, 'student')]);
  await rerender({});
  expect(result.current).toEqual(alone);
});
