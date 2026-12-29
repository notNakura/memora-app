// Avisos (7): rows of `notification`, downloaded by the sync engine. Whether one was read is only known by this phone.
import type { MembershipRole } from '../../services/api/client';
import { localDay, parseUtc, startOfLocalDay } from '../../services/review/dates';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';

export type NoticeType =
  | 'review_due' | 'new_assessment' | 'assessment_closing' | 'plan_reminder' | 'grade_published'
  | 'report_update' | 'endorsement_update' | 'leech_alert' | 'membership_update' | 'join_request';

export type NoticeItem = {
  id: number;
  type: NoticeType;
  title: string;
  body: string;
  /** "pantalla?dato=valor" (docs/08_navegacion.md, Avisos). Null when there is nothing to open. */
  link: string | null;
  createdAt: Date;
  isRead: boolean;
};

type NoticeRow = Pick<NoticeItem, 'id' | 'type' | 'title' | 'body' | 'link'> & { created_at: string; read_at: string | null };

/**
 * The server sends without `link` that a request to an institution was approved. It opens that institution
 * (destinations.ts, 'aprobada'), which is read from the text.
 */
const APPROVED = /^Tu solicitud para unirte a (.+) como (estudiante|profesor|administrador de área|administrador de la institución) fue aprobada\.$/;
export function approvedIn(body: string): { institution: string; role: MembershipRole } | null {
  const [, institution, role] = APPROVED.exec(body) ?? [];
  return role ? { institution, role: APPROVED_ROLES[role] } : null;
}
const APPROVED_ROLES: Record<string, MembershipRole> = {
  estudiante: 'student',
  profesor: 'teacher',
  'administrador de área': 'area_admin',
  'administrador de la institución': 'institution_admin',
};

// Every write waits for a sync that is being written: inside its transaction it would be lost if that one fails.

/** Notices of one account, from all its institutions, the newest first. */
export async function readNotices(db: SyncDatabase, userId: number): Promise<NoticeItem[]> {
  const rows = await runExclusive(db, () =>
    db.getAllAsync<NoticeRow>(
      `SELECT notification_id AS id, type, title, body, link, created_at, read_at FROM notification
        WHERE user_id = ? ORDER BY julianday(created_at) DESC, notification_id DESC`,
      [userId],
    ),
  );
  return rows.map(({ created_at, read_at, ...row }) => ({ ...row, link: row.link ?? (approvedIn(row.body) ? 'aprobada' : null), createdAt: parseUtc(created_at), isRead: read_at !== null }));
}

export async function countUnread(db: SyncDatabase, userId: number): Promise<number> {
  const row = await db.getFirstAsync<{ unread: number }>('SELECT COUNT(*) AS unread FROM notification WHERE user_id = ? AND read_at IS NULL', [userId]);
  return row?.unread ?? 0;
}

/** Marks one notice as read, or all of them without `id`. */
export async function markRead(db: SyncDatabase, userId: number, id: number | null = null): Promise<void> {
  await runExclusive(db, () =>
    db.runAsync('UPDATE notification SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND notification_id = COALESCE(?, notification_id)', [
      new Date().toISOString(), userId, id,
    ]),
  );
}

export type NoticeGroup = { title: string; data: NoticeItem[] };

/** Hoy, Esta semana (from Monday) and Anteriores, without the empty ones. */
export function groupNotices(notices: NoticeItem[], now: Date): NoticeGroup[] {
  const today = startOfLocalDay(now);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const groupOf = ({ createdAt }: NoticeItem) =>
    localDay(createdAt) >= localDay(today) ? 'Hoy' : createdAt >= monday ? 'Esta semana' : 'Anteriores';
  return ['Hoy', 'Esta semana', 'Anteriores']
    .map((title) => ({ title, data: notices.filter((notice) => groupOf(notice) === title) }))
    .filter(({ data }) => data.length > 0);
}
