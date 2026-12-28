import { redirectSystemPath } from '../../app/+native-intent';
import { invitationCode } from '../invitation';

jest.mock('../api/client', () => ({ API_URL: 'https://servidor.ejemplo:10000' }));
jest.mock('expo-secure-store', () => ({ setItemAsync: jest.fn(async () => undefined) }));

it.each([
  ['https://servidor.ejemplo:10000/u/SK3A26', 'SK3A26'],
  ['Servidor.Ejemplo:10000/u/sk3a26', 'SK3A26'],
  ['memora://u/SK3A26/', 'SK3A26'],
  ['memora://u/SK3A26?from=chat', 'SK3A26'],
  ['https://memora.app/u/SK3A26', null],
  ['https://servidor.ejemplo/u/SK3A26', null],
  ['https://servidor.ejemplo:100001/u/SK3A26', null],
  ['https://servidorxejemplo:10000/u/SK3A26', null],
  ['https://servidor.ejemplo:10000@example.com/u/SK3A26', null],
  ['https://example.com/servidor.ejemplo:10000/u/SK3A26', null],
  ['https://example.com/?x=https://servidor.ejemplo:10000/u/SK3A26', null],
  ['memora://u/SK3A2', null],
  ['memora://u/SKIO01', null],
  ['SK3A26', null],
])('%s is the invitation %s', (text, code) => {
  expect(invitationCode(text)).toBe(code);
});

it('an invitation link has no screen of its own, and the other links do not change', () => {
  expect(redirectSystemPath({ path: 'memora://u/SK3A26', initial: true })).toBe('/');
  expect(redirectSystemPath({ path: 'memora://u/SK3A26', initial: false })).toBeNull();
  expect(redirectSystemPath({ path: 'memora://u/wrong', initial: true })).toBe('/');
  expect(redirectSystemPath({ path: 'memora://student', initial: false })).toBe('memora://student');
});
