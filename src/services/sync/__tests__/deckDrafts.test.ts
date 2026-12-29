/**
 * @jest-environment node
 */
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../api/client';
import { decksApi } from '../../api/decks';
import type { PullResponse } from '../../api/sync';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';
import {
  deleteDraft, type DraftDeck, holdDraft, listDrafts, readDraft, releaseDraft, saveDraft, saveEdit, SPENT_ID,
} from '../deckDrafts';
import { countPending } from '../pending';
import { ReadOnlyInstitutionError, recordChange } from '../recordChange';
import { syncNow } from '../syncNow';

const LUIS = { userId: 3, institutionId: 1 };
const ANA = { userId: 4, institutionId: 1 };
const deck = (name = 'Normalización'): DraftDeck => ({
  name, subjectId: 1, visibility: 'private', cards: [{ type: 'basic', unitId: null, front: 'a', back: 'b', options: [] }],
});
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);

let fixture: Awaited<ReturnType<typeof openNodeDb>>;
let steps: string[];
let pull: jest.Mock<Promise<PullResponse>>;
let create: jest.SpyInstance;
let ids: number;
beforeEach(async () => {
  jest.restoreAllMocks();
  fixture = await openNodeDb();
  seedTwoInstitutions(fixture.raw);
  steps = [];
  ids = 0;
  pull = jest.fn(async () => {
    steps.push('pull');
    return { cursor: `c${steps.length}`, tables: {} };
  });
  create = jest.spyOn(decksApi, 'create').mockImplementation(async () => {
    steps.push('create');
    return { deck: { deckId: 40 } };
  });
});
const save = (id: string, publish = true, owner = LUIS, content = deck()) =>
  saveDraft(fixture.db, owner, id, { deck: content, publish, newId: () => `client-${++ids}` });
const sync = (userId = 3) =>
  syncNow({ db: fixture.db, api: { push: jest.fn(), pull }, call: (fn) => fn('tok'), userId, device: 'Android' });
const statuses = async (owner = LUIS) => (await listDrafts(fixture.db, owner)).map((d) => `${d.draftId}:${d.status}`);
const sentIds = () => create.mock.calls.map(([, , body]) => body.clientId);

it('publishes the drafts the person asked to publish, and they leave the phone once their decks arrive', async () => {
  await save('d1');
  await save('d2', false, LUIS, { ...deck(''), subjectId: null });
  expect(await statuses()).toEqual(['d2:draft', 'd1:queued']);
  const outcome = await sync();
  expect(outcome).toMatchObject({ result: 'success', sent: 1, notices: [] });
  expect(create.mock.calls).toEqual([['tok', 1, { ...deck(), clientId: 'client-1' }]]);
  // Received again, so the deck is on the phone at once.
  expect(steps).toEqual(['pull', 'create', 'pull']);
  expect(await listDrafts(fixture.db, LUIS)).toEqual([
    { draftId: 'd2', name: '', subjectName: null, isPersonal: false, cardCount: 1, isPrivate: true, status: 'draft', reason: null },
  ]);
});

it('without connection it waits untouched, and is published when the connection is back', async () => {
  await save('d1');
  pull.mockRejectedValueOnce(offline());
  expect((await sync()).offline).toBe(true);
  expect(create).not.toHaveBeenCalled();
  expect(await statuses()).toEqual(['d1:queued']);
  await sync();
  expect(await statuses()).toEqual([]);
});

it('a lost answer keeps it as sent and the retry repeats the clientId', async () => {
  await save('d1');
  create.mockRejectedValueOnce(offline());
  expect((await sync()).offline).toBe(true);
  expect((await readDraft(fixture.db, LUIS, 'd1'))?.sent).toBe(true);
  // Published, but its deck does not arrive: still there.
  pull.mockImplementationOnce(async () => ({ cursor: 'x', tables: {} })).mockRejectedValueOnce(offline());
  await sync();
  expect(await statuses()).toEqual(['d1:sent']);
  await sync();
  expect(await statuses()).toEqual([]);
  expect(sentIds()).toEqual(['client-1', 'client-1', 'client-1']);
});

it.each([
  [401, 'SESSION_EXPIRED'],
  [429, 'TOO_MANY_REQUESTS'],
  [500, 'INTERNAL'],
])('after a lost answer, a %i does not let it be corrected: the server may already have it', async (status, code) => {
  await save('d1');
  create.mockRejectedValueOnce(offline()).mockRejectedValueOnce(new ApiError(status, code, 'x'));
  await sync();
  await sync();
  expect(await statuses()).toEqual(['d1:sent']);
  expect((await readDraft(fixture.db, LUIS, 'd1'))?.sent).toBe(true);
  await sync();
  expect(await statuses()).toEqual([]);
  expect(sentIds()).toEqual(['client-1', 'client-1', 'client-1']);
});

it('rejected: kept with its reason, told, not sent again until it is corrected', async () => {
  await save('d1');
  await save('d2', true, LUIS, deck('Otro'));
  const fields = { 'cards.0.back': 'Tarjeta 1: falta el reverso.' };
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', fields));
  const outcome = await sync();
  expect(outcome).toMatchObject({ result: 'partial', sent: 1, rejected: 1 });
  expect(outcome.notices).toEqual(['No se guardó el mazo «Normalización». Ábrelo en Mazos, en Mis mazos, para ver el motivo y corregirlo.']);
  expect(await readDraft(fixture.db, LUIS, 'd1')).toMatchObject({ sent: false, rejected: { reason: 'Revisa los datos marcados.', fields } });
  // Mis mazos says which card it is.
  expect((await listDrafts(fixture.db, LUIS)).map((d) => d.reason)).toEqual(['Tarjeta 1: falta el reverso.']);
  await sync();
  expect(create).toHaveBeenCalledTimes(2);
  await save('d1');
  await sync();
  expect(sentIds()).toEqual(['client-1', 'client-2', 'client-1']);
  expect(await statuses()).toEqual([]);
});

it('a clientId already spent by a deleted deck is replaced when the person publishes again', async () => {
  await save('d1');
  create.mockRejectedValueOnce(new ApiError(409, 'CLIENT_ID_USED', 'Ese mazo ya se había creado antes.'));
  await sync();
  expect((await readDraft(fixture.db, LUIS, 'd1'))?.rejected?.reason).toBe(SPENT_ID);
  await save('d1');
  await sync();
  expect(sentIds()).toEqual(['client-1', 'client-2']);
});

it('a failure of the server leaves it in the queue and does not stop the others', async () => {
  await save('d1');
  await save('d2');
  create.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Ocurrió un error inesperado.'));
  expect(await sync()).toMatchObject({ offline: false, retry: true });
  expect(await statuses()).toEqual(['d1:queued']);
  pull.mockRejectedValueOnce(new ApiError(503, 'UNKNOWN', 'x'));
  expect(await sync()).toMatchObject({ offline: false, retry: true });
  expect((await sync()).retry).toBeFalsy();
  expect(await statuses()).toEqual([]);
});

it('with many problems, Mis mazos says the first ones and how many are left', async () => {
  await save('d1');
  const fields = Object.fromEntries([1, 2, 3, 4].map((n) => [`cards.${n - 1}.back`, `Tarjeta ${n}: falta el reverso.`]));
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', fields));
  await sync();
  expect((await listDrafts(fixture.db, LUIS))[0].reason).toBe('Tarjeta 1: falta el reverso. Tarjeta 2: falta el reverso. Hay 2 datos más por corregir.');
});

it('signing out counts the drafts that are waiting to be published, not the others', async () => {
  await save('d1');
  await save('d2', false);
  await save('d3', true, ANA);
  await saveEdit(fixture.db, LUIS, 6, { base: {}, form: {} });
  expect(await countPending(fixture.db, 3)).toMatchObject({ total: 0, unsent: 1 });
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'x'));
  await sync();
  expect(await countPending(fixture.db, 3)).toMatchObject({ total: 0, unsent: 0 });
});

it('one being written is skipped until its screen closes', async () => {
  await save('d1');
  holdDraft('d1', 'writing');
  await sync();
  expect(create).not.toHaveBeenCalled();
  expect(releaseDraft('d1')).toBe(true);
  await sync();
  expect(create).toHaveBeenCalledTimes(1);
  expect(releaseDraft('d1')).toBe(false);
});

it('one deleted while it is being sent does not come back', async () => {
  await save('d1');
  create.mockImplementationOnce(async () => {
    await deleteDraft(fixture.db, 3, 'd1');
    throw new ApiError(400, 'VALIDATION', 'x');
  });
  await sync();
  expect(await statuses()).toEqual([]);
});

it('each account sees and publishes only its own, in each institution', async () => {
  await save('d1');
  await save('d2', true, ANA);
  await save('d3', false, { ...LUIS, institutionId: 2 });
  expect(await statuses()).toEqual(['d1:queued']);
  expect(await statuses(ANA)).toEqual(['d2:queued']);
  expect(await readDraft(fixture.db, LUIS, 'd2')).toBeNull();
  expect(await readDraft(fixture.db, LUIS, 'd3')).toBeNull();
  await deleteDraft(fixture.db, 3, 'd2');
  await sync();
  expect(sentIds()).toEqual(['client-1']);
  expect(await statuses(ANA)).toEqual(['d2:queued']);
});

it('when another account signs in while one is being sent, the rest are not published in its name', async () => {
  await save('d1');
  await save('d2');
  await save('d3', true, ANA);
  let signedIn = 3;
  const syncAs = (userId: number) =>
    syncNow({
      db: fixture.db, api: { push: jest.fn(), pull }, userId, device: 'Android',
      call: async (fn, owner) => {
        if (owner !== signedIn) throw new ApiError(401, 'SESSION_CHANGED', 'x');
        return fn(`token-${signedIn}`);
      },
    });
  create.mockImplementationOnce(async () => {
    signedIn = 4;
    return { deck: { deckId: 40 } };
  });
  await syncAs(3);
  const calls = () => create.mock.calls.map(([token, , body]) => [token, body.clientId]);
  expect(calls()).toEqual([['token-3', 'client-1']]);
  // d1 waits for its deck to arrive; d2 was never sent, so it can still be corrected.
  expect(await statuses()).toEqual(['d2:queued', 'd1:sent']);
  await syncAs(4);
  expect(calls()).toEqual([['token-3', 'client-1'], ['token-4', 'client-3']]);
  expect(await statuses()).toEqual(['d2:queued', 'd1:sent']);
  expect(await statuses(ANA)).toEqual([]);
});

it('leaving an institution discards the drafts of this account before publishing them, not those of another', async () => {
  await save('d1');
  await save('d2', true, ANA);
  pull.mockResolvedValueOnce({ cursor: 'c', tables: { membership: [{ membership_id: 5, user_id: 3, institution_id: 1, role: 'student', status: 'removed' }] } });
  expect((await sync()).notices).toEqual(['Ya no perteneces a UNERG. Borramos sus datos de este teléfono y descartamos 1 cambio sin enviar.']);
  expect(create).not.toHaveBeenCalled();
  expect(await statuses(ANA)).toEqual(['d2:queued']);
});

it('a suspended institution takes no drafts, and the previous version is kept', async () => {
  await save('d1');
  fixture.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await expect(save('d1', true, LUIS, deck('Otro'))).rejects.toBeInstanceOf(ReadOnlyInstitutionError);
  expect((await readDraft(fixture.db, LUIS, 'd1'))?.deck.name).toBe('Normalización');
  // Another account had already received the suspension: this one is told too.
  pull.mockResolvedValueOnce({ cursor: 'c', tables: { institution: [{ institution_id: 1, name: 'UNERG', type: 'university', join_code: 'X', status: 'suspended', created_by: 1 }] } });
  expect((await sync()).notices).toEqual([expect.stringContaining('Descartamos 1 cambio sin enviar.')]);
});

it('the clientId of an unconfirmed copy is not a draft', async () => {
  await recordChange(fixture.db, 'deck', 'copy-1', 'insert', { author_id: 3, institution_id: 1, source_deck_id: 2 });
  expect(await statuses()).toEqual([]);
  await sync();
  expect(create).not.toHaveBeenCalled();
});
