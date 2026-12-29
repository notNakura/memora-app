import type { AssessmentSummary } from '../assessmentList';
import type { AttemptResult } from '../attemptResults';
import { countToday } from '../pendingWork';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));

const assessment = (isElsewhere: boolean) => ({ isElsewhere, phase: 'open' }) as AssessmentSummary;
const plan = (day: number, next: number) => ({ plan: { days: 3, day, total: 3, done: 1, pending: [{ cardId: 1, day: next }] } }) as AttemptResult;

it('counts what can be done today on this phone: not what goes on in another one, nor the cards of the next days', () => {
  expect(countToday({ assessments: [], results: [] })).toBe(0);
  expect(countToday({ assessments: [assessment(false), assessment(true)], results: [plan(2, 1), plan(2, 2), plan(1, 2)] })).toBe(3);
});
