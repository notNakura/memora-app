// Notices on top of seedTwoInstitutions (tests only).
import type { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';

type Raw = Awaited<ReturnType<typeof openNodeDb>>['raw'];
type Fields = { user?: number; type?: string; title?: string; body?: string; link?: string | null; at?: string; readAt?: string | null };

export function addNotice(raw: Raw, id: number, fields: Fields = {}) {
  const { user = 3, type = 'membership_update', title = `Aviso ${id}`, body = 'Texto.', link = null, at = '2026-12-01T12:00:00.5', readAt = null } = fields;
  raw.exec('PRAGMA foreign_keys = OFF');
  raw
    .prepare('INSERT INTO notification (notification_id, user_id, type, title, body, link, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user, type, title, body, link, at, readAt);
}
