import { checkGrant, EMPTY_GRANT, grantedText, grantOf } from '../grant';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const RULES = { phase: 'open' as const, closesAt: '2027-01-15T12:00:00', totalTimeMin: 30, timePerQuestionSec: null };
const NONE = { extraTimeSec: 0, newClosesAt: null };
const form = (over: object) => ({ ...EMPTY_GRANT, reason: 'Reposo', ...over });
const fieldsOf = (...args: [object, object?, object?]) =>
  Object.keys(checkGrant(form(args[0]), { ...RULES, ...args[1] }, { ...NONE, ...args[2] }, NOW));

it('asks for the reason and something to grant', () => {
  expect(fieldsOf({ minutes: '10' })).toEqual([]);
  expect(fieldsOf({ closesAt: '2027-01-16T12:00:00.000Z' })).toEqual([]);
  expect(fieldsOf({ minutes: '10', reason: ' ' })).toEqual(['reason']);
  expect(fieldsOf({})).toEqual(['minutes']);
  for (const minutes of ['601', '1.5', '-1', 'x', '0']) expect(fieldsOf({ minutes })).toEqual(['minutes']);
  // The minutes are taken back, and the date granted before stays.
  expect(fieldsOf({ minutes: '0' }, {}, { newClosesAt: '2027-01-20T12:00:00' })).toEqual([]);
});

it('the date is after now and after the closing of everybody', () => {
  expect(fieldsOf({ closesAt: '2027-01-09T12:00:00.000Z' })).toEqual(['closesAt']);
  expect(fieldsOf({ closesAt: '2027-01-15T12:00:00.000Z' })).toEqual(['closesAt']);
});

it('minutes are of no use once it closed for the student', () => {
  const closed = { closesAt: '2027-01-08T12:00:00' };
  expect(fieldsOf({ minutes: '10' }, closed)).toEqual(['closesAt']);
  expect(fieldsOf({ minutes: '10' }, { phase: 'closed' })).toEqual(['closesAt']);
  expect(fieldsOf({ minutes: '10' }, closed, { newClosesAt: '2027-01-12T12:00:00' })).toEqual([]);
  expect(fieldsOf({ minutes: '10', closesAt: '2027-01-11T12:00:00.000Z' }, closed)).toEqual([]);
});

it('without a time limit only the date counts', () => {
  const free = { totalTimeMin: null };
  expect(fieldsOf({ minutes: '10' }, free)).toEqual(['closesAt']);
  const written = form({ minutes: '10', closesAt: '2027-01-16T12:00:00.000Z', reason: ' Reposo ' });
  expect(grantOf(written, { ...RULES, ...free })).toEqual({ newClosesAt: '2027-01-16T12:00:00.000Z', reason: 'Reposo' });
  expect(grantOf(form({ minutes: '10' }), RULES)).toEqual({ extraTimeSec: 600, reason: 'Reposo' });
});

it('tells what was granted before', () => {
  expect(grantedText(NONE)).toBeNull();
  expect(grantedText({ extraTimeSec: 90, newClosesAt: '2099-01-20T12:00:00' })).toMatch(/^\+90 s y cierre propio el \d+ ene 2099, /);
});
