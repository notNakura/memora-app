/**
 * @jest-environment node
 */
// Ingreso (01) after the session ended by itself, with the real local schema.
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { recordChange } from '../../../services/sync/recordChange';

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
let mockEnded: { userId: number | null } | null;
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
let mockLastEmail: string | null = null;
jest.mock('../session', () => ({ useSession: () => ({ lastEmail: mockLastEmail, signupChoice: 'teacher', ended: mockEnded }) }));

import AccessRoute from '../../../app/(auth)/index';
import { SESSION_ENDED, unsentText } from '../useSessionEndedNotice';

const [LUIS, ANA] = [3, 4];
beforeEach(async () => {
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec("PRAGMA foreign_keys = OFF; INSERT INTO app_user (user_id, email) VALUES (4, 'ana@example.com');");
  for (const [student_id, deck_id] of [[LUIS, 1], [LUIS, 2], [ANA, 1]]) {
    await recordChange(mockFixture.db, 'deck_subscription', `${student_id}:${deck_id}`, 'insert', { student_id, deck_id });
  }
});
const show = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <AccessRoute />
    </SafeAreaProvider>,
  );
  await act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  });
};

it('after «Cambiar correo» the use chosen is still chosen; after signing out it is not', async () => {
  mockEnded = null;
  mockLastEmail = 'ana@example.com';
  await show();
  expect(screen.getByRole('radio', { name: /^Soy profesor/ })).toBeChecked();
  await screen.unmount();
  mockLastEmail = null;
  await show();
  expect(screen.getByRole('radio', { name: /^Soy estudiante/ })).toBeChecked();
});

it('says that what that account had not sent will be sent when it comes back', async () => {
  mockEnded = { userId: LUIS };
  await show();
  expect(screen.getByLabelText(`${SESSION_ENDED} ${unsentText(2)}`)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeTruthy();
});

it('when it had ended before opening the app, it is about the account that synced last', async () => {
  mockFixture.raw.exec("INSERT INTO sync_log (user_id, device, result) VALUES (3, 'Web', 'success'), (4, 'Web', 'success')");
  mockEnded = { userId: null };
  await show();
  expect(screen.getByLabelText(`${SESSION_ENDED} ${unsentText(1)}`)).toBeTruthy();
});

it('with everything sent it only says why the person is there, and nothing when they signed out', async () => {
  mockFixture.raw.exec('DELETE FROM pending_change');
  mockEnded = { userId: LUIS };
  await show();
  expect(screen.getByLabelText(SESSION_ENDED)).toBeTruthy();
  mockEnded = null;
  await show();
  expect(screen.queryByLabelText(new RegExp(SESSION_ENDED))).toBeNull();
  expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeTruthy();
});
