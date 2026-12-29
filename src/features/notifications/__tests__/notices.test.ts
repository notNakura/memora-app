/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { applyPull } from '../../../services/sync/applyPull';
import { addNotice } from '../__fixtures__/notices';
import { groupNotices, markRead, readNotices } from '../notices';
import { noticeText, noticeTime } from '../noticeTexts';

jest.mock('expo-crypto', () => ({}));

it('lists the notices of one account, the newest first, and marks only its own', async () => {
  const { db, raw } = await openNodeDb();
  addNotice(raw, 1, { at: '2026-12-01T12:00:00' });
  addNotice(raw, 2, { at: '2026-12-02 09:00:00' });
  addNotice(raw, 3, { at: '2026-12-02T08:00:00.123456' });
  addNotice(raw, 4, { user: 4 });
  const unread = async (user: number) => (await readNotices(db, user)).filter((n) => !n.isRead).map((n) => n.id);
  expect(await unread(3)).toEqual([2, 3, 1]);
  await markRead(db, 3, 4);
  expect(await unread(4)).toEqual([4]);
  await markRead(db, 3, 3);
  expect(await unread(3)).toEqual([2, 1]);
  await markRead(db, 3);
  expect(await unread(3)).toEqual([]);
  expect(await unread(4)).toEqual([4]);
});

it('gives something to open to the approval of an institution, which comes without a link', async () => {
  const { db, raw } = await openNodeDb();
  addNotice(raw, 1, { body: 'Tu solicitud para unirte a UNERG como profesor fue aprobada.' });
  addNotice(raw, 2, { body: 'Tu solicitud para unirte a UNERG como profesor fue rechazada.' });
  addNotice(raw, 3, { body: 'Ya estás en SI III · A.', link: 'inicio/institucion/1' });
  const links = new Map((await readNotices(db, 3)).map((n) => [n.id, n.link]));
  expect([links.get(1), links.get(2), links.get(3)]).toEqual(['aprobada', null, 'inicio/institucion/1']);
});

it('a sync does not mark a read notice as new again', async () => {
  const { db, raw } = await openNodeDb();
  seedTwoInstitutions(raw);
  addNotice(raw, 1);
  await markRead(db, 3);
  const row = { notification_id: 1, user_id: 3, type: 'membership_update', title: 'Aviso 1', body: 'Texto.', link: null, created_at: '2026-12-01T12:00:00.5', read_at: null };
  await applyPull(db, { cursor: 'c', tables: { notification: [row] } }, 3);
  expect((await readNotices(db, 3))[0].isRead).toBe(true);
});

it('groups them by today, this week from Monday, and before', () => {
  const at = (day: number, hour = 12) => new Date(2026, 11, day, hour);
  const notice = (id: number, createdAt: Date) => ({ id, type: 'review_due' as const, title: '', body: '', link: null, createdAt, isRead: false });
  const notices = [notice(1, at(9, 0)), notice(2, at(8, 23)), notice(3, at(7, 0)), notice(4, at(6, 23))];
  const groups = (now: Date) => groupNotices(notices, now).map((g) => [g.title, g.data.map((n) => n.id)]);
  // Wednesday 9 December 2026.
  expect(groups(at(9))).toEqual([['Hoy', [1]], ['Esta semana', [2, 3]], ['Anteriores', [4]]]);
  expect(groups(at(20))).toEqual([['Anteriores', [1, 2, 3, 4]]]);
  expect([noticeTime(at(9, 19), at(9)), noticeTime(at(8), at(9))]).toEqual(['7:00\u00a0p.\u00a0m.', '8\u00a0dic']);
});

it('adapts the role to the registered sex, and is neutral without it', () => {
  const own = (title: string, body: string) => ({ type: 'membership_update' as const, title, body });
  const approved = own('Ya eres profesor', 'Tu ingreso como profesor en Academia de profesor Pérez fue confirmado.');
  expect(noticeText(approved, 'female')).toEqual({ title: 'Ya eres profesora', body: 'Tu ingreso como profesora en Academia de profesor Pérez fue confirmado.' });
  expect(noticeText(approved, 'male')).toEqual({ title: approved.title, body: approved.body });
  expect(noticeText(approved, null).title).toBe('Ya eres docente');
  expect(noticeText(approved, 'unspecified').title).toBe('Ya eres docente');
  expect(noticeText(own('Nuevo rol de administrador', 'Tu solicitud para unirte a UNERG como profesor fue rechazada.'), null)).toEqual({
    title: 'Nuevo rol de administración', body: 'Tu solicitud para unirte a UNERG como docente fue rechazada.',
  });
  // Not about this person: never with their sex.
  const request = { type: 'join_request' as const, title: 'Nueva solicitud de ingreso', body: 'Ana Pérez pidió unirse a UNERG como profesor.' };
  expect(noticeText(request, 'male').body).toBe('Ana Pérez pidió unirse a UNERG como docente.');
});
