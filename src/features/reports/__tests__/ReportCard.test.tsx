/**
 * @jest-environment node
 */
// Reportar error (20) with the real local schema and the real sync engine; only the server is fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { ChangeResult, OutgoingChange, SyncApi } from '../../../services/api/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { READ_ONLY_MESSAGE } from '../../../services/sync/recordChange';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { syncAfterChange } from '../../../services/sync/syncNow';

const STUDENT = 3;
let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 3 } }) }));

import type { ReportableCard } from '../reportCard';
import { REPORT_TEXTS } from '../ReportError';
import { ReportCard } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const card: ReportableCard = { cardId: 10, front: 'Una clave ____ identifica cada fila.', back: 'primaria', topic: 'SI3 · Unidad 2' };

/** Like the server: a report it already has, by its content and its date, is a duplicate. */
let server: { online: boolean; loseAnswer: boolean; refuse: string | null; reports: OutgoingChange['payload'][]; pull: SyncApi['pull'] };
const api: SyncApi = {
  push: async (_token, { changes }) => {
    if (!server.online) throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
    const results = changes.map(({ id, payload }): ChangeResult => {
      if (server.refuse) return { id, status: 'rejected', reason: server.refuse };
      const known = server.reports.findIndex((r) => JSON.stringify(r) === JSON.stringify(payload));
      if (known >= 0) return { id, status: 'duplicate', serverId: 100 + known };
      return { id, status: 'applied', serverId: 99 + server.reports.push(payload) };
    });
    if (server.loseAnswer) throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
    return { results, conflicts: 0 };
  },
  pull: (...args) => server.pull(...args),
};
const sync = () => syncAfterChange({ db: mockFixture.db, api, call: (fn) => fn('tok'), userId: STUDENT, device: 'Web' });

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  });
const onClose = jest.fn();
const open = async (shown = card) => {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ReportCard card={shown} onClose={onClose} />
    </SafeAreaProvider>,
  );
  await openAgain();
};
const openAgain = () => settle(() => fireEvent.press(screen.getByRole('link', { name: /^Reportar error en «.+»$/ })));
const press = (name: string) => settle(() => fireEvent.press(screen.getByRole('button', { name })));
const choose = (name: string) => settle(() => fireEvent.press(screen.getByRole('radio', { name })));
const write = (text: string) => settle(() => fireEvent.changeText(screen.getByLabelText('Detalle (opcional)'), text));
const local = () => mockFixture.all('SELECT report_id, card_id, reason, description FROM error_report');
const queued = () => mockFixture.all("SELECT record_id, institution_id FROM pending_change WHERE table_name = 'error_report'");

let unregister: () => void;
beforeEach(async () => {
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  server = { online: true, loseAnswer: false, refuse: null, reports: [], pull: async () => ({ cursor: 'c', tables: {} }) };
  onClose.mockClear();
  unregister = registerSyncRunner(sync);
});
afterEach(() => unregister());

it('without connection the report waits on the phone; when it is back it is sent once', async () => {
  server.online = false;
  await open();
  expect(screen.getByText('Respuesta: primaria')).toBeTruthy();
  await choose('Falta una respuesta válida');
  await write('  También "clave principal".  ');
  // A double tap saves one.
  await settle(() => {
    const send = screen.getByRole('button', { name: 'Enviar reporte' });
    fireEvent.press(send);
    fireEvent.press(send);
  });
  expect(screen.getByText(REPORT_TEXTS.saved)).toBeTruthy();
  expect(screen.queryByRole('link', { name: /^Reportar error en «.+»$/ })).toBeNull();
  const saved = { card_id: 10, reason: 'missing_answer', description: 'También "clave principal".' };
  expect(local()).toEqual([{ report_id: -1, ...saved }]);
  expect(queued()).toEqual([{ record_id: '-1', institution_id: 1 }]);

  // It arrives, but the answer is lost: it is sent again as it was, and the server knows it.
  Object.assign(server, { online: true, loseAnswer: true });
  await settle(sync);
  expect(queued()).toHaveLength(1);
  server.loseAnswer = false;
  await settle(sync);
  await settle(sync);
  expect(server.reports).toEqual([{ report_id: -1, reporter_id: STUDENT, reported_at: expect.stringMatching(/Z$/), ...saved }]);
  expect(local()).toEqual([{ report_id: 100, ...saved }]);
  expect(queued()).toEqual([]);
});

it('a rejected report is told with its reason and not sent again', async () => {
  server.refuse = 'Esa tarjeta ya no está en el mazo.';
  mockFixture.raw.exec("UPDATE card SET front = '¿Qué es una clave?' WHERE card_id = 10");
  server.online = false;
  await open();
  await choose('La respuesta es incorrecta');
  await press('Enviar reporte');
  server.online = true;
  const outcome = await sync();
  expect(outcome.notices).toEqual(['No se envió tu reporte de «¿Qué es una clave?». Esa tarjeta ya no está en el mazo.']);
  expect(local()).toEqual([]);
  expect((await sync()).sent).toBe(0);
});

it.each([
  ['the server no longer gives the card', async () => ({ cursor: 'c', tables: { card: [] } })],
  ['the download fails', () => Promise.reject(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE))],
] as [string, SyncApi['pull']][])('a rejected report does not show what another account downloaded: %s', async (_case, pull) => {
  server.online = false;
  await open();
  await choose('La respuesta es incorrecta');
  await press('Enviar reporte');
  // The author signs in on this phone: the deck is private now and the card has a new text.
  mockFixture.raw.exec("UPDATE card SET front = 'Texto privado nuevo' WHERE card_id = 10");
  Object.assign(server, { online: true, refuse: 'Ese mazo ya no está disponible para ti.', pull });
  expect((await sync()).notices).toEqual(['No se envió tu reporte de una tarjeta. Ese mazo ya no está disponible para ti.']);
  expect(local()).toEqual([]);
});

it('asks for the reason, and closing without sending keeps what was written', async () => {
  await open();
  await write('No se entiende');
  await press('Enviar reporte');
  expect(screen.getByText(REPORT_TEXTS.noReason)).toBeTruthy();
  await press('Cerrar sin enviar');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(local()).toEqual([]);
  await openAgain();
  expect(screen.getByLabelText('Detalle (opcional)').props.value).toBe('No se entiende');
});

it('reports a card that is not on the phone, of a deck the person has not added', async () => {
  await open({ ...card, cardId: 90, institutionId: 1 });
  await choose('Contenido inapropiado');
  await press('Enviar reporte');
  expect(server.reports).toMatchObject([{ card_id: 90, reason: 'inappropriate', description: null }]);
  expect(local()).toMatchObject([{ report_id: 100, card_id: 90 }]);
});

it('says why it cannot be saved in a suspended institution', async () => {
  mockFixture.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await open();
  await choose('La pregunta es confusa');
  await press('Enviar reporte');
  expect(screen.getByText(READ_ONLY_MESSAGE)).toBeTruthy();
  expect(queued()).toEqual([]);
});
