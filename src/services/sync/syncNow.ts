// One sync run (docs/07_sincronizacion.md): send pending changes, receive the server's, send the streak, log it in sync_log.
// It never throws: without network the queue stays and the run is logged as failed.
import { ApiError } from '../api/client';
import type { OutgoingChange, SyncApi } from '../api/sync';
import { type Access, type AccessNotice, applyPull } from './applyPull';
import { publishDrafts } from './deckDrafts';
import { admitsPersonalDecks, type SyncDatabase, withForeignKeysOff } from './database';
import { hasHeld, type PendingRow, readUnsent } from './pending';
import { UPLOAD_TABLES } from './tables';

export type SyncOutcome = {
  result: 'success' | 'partial' | 'failed';
  /** The run failed because there was no connection. */
  offline: boolean;
  /** Something is left to send that may work in a while: there was no connection or the server failed. */
  retry?: boolean;
  /** With `retry`: there are reviews, answers or other changes to send, not only drafts of decks. */
  unsent?: boolean;
  sent: number;
  received: number;
  conflicts: number;
  rejected: number;
  /** Spanish messages for the person (suspended or removed institutions). */
  notices: string[];
  /** Which of the notices are about losing the access to an institution: they are over once `access` has it again. */
  accessNotices?: AccessNotice[];
  /** Missing when nothing was received. */
  access?: Access;
  /** Attempts of this phone it discarded because their teacher voided them. */
  voidedAttempts?: string[];
  /** Spanish message of the error that stopped the run. */
  error?: string;
};

export type SyncDeps = {
  db: SyncDatabase;
  api: SyncApi;
  /** Runs an API call with a valid access token of `userId`; it fails when the session is no longer that person's. */
  call: <T>(fn: (accessToken: string) => Promise<T>, userId: number) => Promise<T>;
  userId: number;
  /** Shown in sync_log.device, e.g. "Android – Memora". */
  device: string;
};

const PUSH_BATCH = 200;

type Listener = (outcome: SyncOutcome, userId: number) => void;
const listeners = new Set<Listener>();
/** Subscribes to every finished run and whose it was (e.g. to show its notices); returns the unsubscribe function. */
export function onSyncFinished(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A screen that fails to refresh must not stop the other listeners nor the sync waiting for this one. */
function notify(outcome: SyncOutcome, userId: number) {
  for (const listener of [...listeners]) {
    try {
      listener(outcome, userId);
    } catch (err) {
      console.error('onSyncFinished listener failed', err);
    }
  }
}

const lastOutcomes = new WeakMap<SyncDatabase, SyncOutcome>();
/** Result of the latest run since the app opened; tells "no connection" from "the server failed". */
export const lastSyncOutcome = (db: SyncDatabase): SyncOutcome | null => lastOutcomes.get(db) ?? null;

async function lastCursor(db: SyncDatabase, userId: number) {
  const row = await db.getFirstAsync<{ cursor: string }>(
    'SELECT cursor FROM sync_log WHERE user_id = ? AND cursor IS NOT NULL ORDER BY sync_id DESC LIMIT 1', [userId],
  );
  return row?.cursor ?? null;
}

async function log(db: SyncDatabase, deps: SyncDeps, o: SyncOutcome, cursor: string | null) {
  // sync_log.user_id references app_user, which the first pull has not downloaded yet.
  await withForeignKeysOff(db, () =>
    db.runAsync(
      `INSERT INTO sync_log (user_id, device, records_sent, records_received, conflicts, result, cursor)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [deps.userId, deps.device.slice(0, 60), o.sent, o.received, o.conflicts, o.result, cursor],
    ),
  );
}

/** Everything but the streak, which is first joined with the server's (see applyStreak) and sent after the pull. */
const SENT_FIRST = UPLOAD_TABLES.filter((table) => table !== 'streak');

async function sendStreak({ db, api, call, userId, device }: SyncDeps, outcome: SyncOutcome) {
  const pending = await db.getAllAsync<PendingRow>(
    "SELECT * FROM pending_change WHERE user_id = ? AND table_name = 'streak' AND rejected_reason IS NULL ORDER BY change_id", [userId],
  );
  if (!pending.length) return;
  const changes = pending.map(
    (p): OutgoingChange => ({ id: p.change_id, table: 'streak', op: 'insert', recordId: p.record_id, payload: JSON.parse(p.payload_json) }),
  );
  const { results, conflicts } = await call((token) => api.push(token, { device, changes }), userId);
  outcome.sent += changes.length;
  outcome.conflicts += conflicts;
  for (const { id, status, reason } of results) {
    if (status !== 'rejected') {
      await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [id]);
      continue;
    }
    outcome.rejected += 1;
    await db.runAsync('UPDATE pending_change SET rejected_reason = ? WHERE change_id = ?', [reason ?? 'El servidor rechazó este cambio.', id]);
  }
}

type RefusedReport = { cardId: number; reason: string };

/** A rejected report is not kept: sending it again would not help. Returns what its notice needs. */
async function dropReport(db: SyncDatabase, change: PendingRow, reason = 'El servidor lo rechazó.'): Promise<RefusedReport> {
  await db.runAsync('DELETE FROM error_report WHERE report_id = ?', [Number(change.record_id)]);
  await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [change.change_id]);
  return { cardId: (JSON.parse(change.payload_json) as { card_id: number }).card_id, reason };
}

/**
 * The card is quoted only after a pull, which leaves just the cards this person can see: before it, the phone may hold
 * the text another account downloaded.
 */
async function refusedReportNotice(db: SyncDatabase, { cardId, reason }: RefusedReport, pulled: boolean) {
  const card = pulled ? await db.getFirstAsync<{ front: string }>('SELECT front FROM card WHERE card_id = ?', [cardId]) : null;
  const front = card && (card.front.length > 60 ? `${card.front.slice(0, 59)}…` : card.front);
  return `No se envió tu reporte${front ? ` de «${front}»` : ' de una tarjeta'}. ${reason}`;
}

async function run(deps: SyncDeps): Promise<SyncOutcome> {
  const { db, api, call, userId } = deps;
  const outcome: SyncOutcome = {
    result: 'success',
    offline: false,
    sent: 0,
    received: 0,
    conflicts: 0,
    rejected: 0,
    notices: [],
  };
  let cursor: string | null = null;
  const notices = new Set<string>();
  const refusedReports: RefusedReport[] = [];
  try {
    // Rejected changes stay queued with their reason but are not sent again; the decks not published yet go after the
    // pull below.
    const pending = await readUnsent(db, userId, SENT_FIRST);
    const held = await hasHeld(db, userId);
    for (let i = 0; i < pending.length; i += PUSH_BATCH) {
      const batch = pending.slice(i, i + PUSH_BATCH);
      const changes: OutgoingChange[] = batch.map((p) => ({
        id: p.change_id,
        table: p.table_name,
        op: p.operation as OutgoingChange['op'],
        recordId: p.record_id,
        payload: JSON.parse(p.payload_json),
      }));
      const response = await call((token) => api.push(token, { device: deps.device, changes }), userId);
      outcome.sent += batch.length;
      outcome.conflicts += response.conflicts;
      for (const r of response.results) {
        const change = batch.find((p) => p.change_id === r.id);
        if (!change) continue;
        if (r.status === 'rejected') {
          outcome.rejected += 1;
          if (change.table_name === 'deck_subscription') {
            // Not kept: the pull below brings back what the server has, and the person can try again.
            await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [r.id]);
            notices.add(`No se guardó un cambio en tus mazos. ${r.reason ?? ''}`.trim());
            continue;
          }
          if (change.table_name === 'error_report') {
            refusedReports.push(await dropReport(db, change, r.reason));
            continue;
          }
          await db.runAsync('UPDATE pending_change SET rejected_reason = ? WHERE change_id = ?', [
            r.reason ?? 'El servidor rechazó este cambio.',
            r.id,
          ]);
          continue;
        }
        await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [r.id]);
        if (change.table_name === 'review_log') {
          await db.runAsync('UPDATE review_log SET is_synced = 1 WHERE review_id = ?', [change.record_id]);
        }
        // error_report ids are assigned by the server; adopt it locally.
        if (change.table_name === 'error_report' && r.serverId !== undefined && r.serverId !== Number(change.record_id)) {
          await withForeignKeysOff(db, () =>
            db.runAsync('UPDATE error_report SET report_id = ? WHERE report_id = ?', [r.serverId!, Number(change.record_id)]),
          );
        }
      }
    }

    const receive = async () => {
      const since = cursor ?? (await lastCursor(db, userId));
      const personalDecks = await admitsPersonalDecks(db);
      const pull = await call((token) => api.pull(token, since, { personalDecks }), userId);
      const applied = await applyPull(db, pull, userId);
      outcome.received += applied.received;
      applied.notices.forEach((notice) => notices.add(notice));
      outcome.accessNotices = [...(outcome.accessNotices ?? []), ...applied.accessNotices];
      outcome.access = applied.access;
      if (applied.voidedAttempts.length > 0) outcome.voidedAttempts = applied.voidedAttempts;
      cursor = pull.cursor;
    };
    await receive();
    // The institution came back: what was held for it goes in another run.
    if (held && (await readUnsent(db, userId, SENT_FIRST)).length > 0) outcome.retry = outcome.unsent = true;
    await sendStreak(deps, outcome);
    // After a pull: there is a connection, and the drafts of an institution the person left are gone.
    const published = await publishDrafts(deps, outcome, notices);
    if (published.length > 0) {
      await receive();
      for (const id of published) await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [id]);
    }
    if (outcome.rejected > 0) outcome.result = 'partial';
  } catch (err) {
    outcome.offline = err instanceof ApiError && err.code === 'NETWORK';
    outcome.retry = outcome.offline || (err instanceof ApiError && (err.status === 429 || err.status >= 500));
    outcome.unsent = (await readUnsent(db, userId)).length > 0;
    outcome.result = outcome.sent > 0 || cursor ? 'partial' : 'failed';
    outcome.error = err instanceof Error ? err.message : String(err);
  }
  for (const report of refusedReports) notices.add(await refusedReportNotice(db, report, cursor !== null));
  outcome.notices = [...notices];
  await log(db, deps, outcome, cursor);
  return outcome;
}

type Run = { userId: number; promise: Promise<SyncOutcome> };
const inFlight = new WeakMap<SyncDatabase, Run>();
/** Last run waiting for its turn: asked with syncAfterChange, or by an account that signed in during another's run. */
const queued = new WeakMap<SyncDatabase, Run>();

/** A run is in progress or about to start. In an onSyncFinished listener, the finished run no longer counts. */
export const isSyncing = (db: SyncDatabase) => inFlight.has(db) || queued.has(db);

/**
 * Pushes then pulls; one run at a time per database (a second call of the same account while one runs gets the same
 * result; another account waits for its turn). Never throws.
 */
export function syncNow(deps: SyncDeps): Promise<SyncOutcome> {
  const { db, userId } = deps;
  const running = inFlight.get(db);
  if (running) return running.userId === userId ? running.promise : enqueue(deps, running);
  const promise = run(deps)
    .catch(
      (err): SyncOutcome => ({
        result: 'failed',
        offline: false,
        sent: 0,
        received: 0,
        conflicts: 0,
        rejected: 0,
        notices: [],
        error: err instanceof Error ? err.message : String(err),
      }),
    )
    .then((outcome) => {
      inFlight.delete(db);
      lastOutcomes.set(db, outcome);
      notify(outcome, userId);
      return outcome;
    });
  inFlight.set(db, { userId, promise });
  return promise;
}

function enqueue(deps: SyncDeps, running: Run): Promise<SyncOutcome> {
  const { db, userId } = deps;
  const waiting = queued.get(db);
  if (waiting?.userId === userId) return waiting.promise;
  const next: Run = {
    userId,
    promise: (waiting ?? running).promise.then(() => {
      if (queued.get(db) === next) queued.delete(db);
      return syncNow(deps);
    }),
  };
  queued.set(db, next);
  return next.promise;
}

/**
 * Sync after a change made on the server (joining or leaving a section): a run already in progress may have
 * read the server before the change, so this one waits for it and runs again. Never throws.
 */
export function syncAfterChange(deps: SyncDeps): Promise<SyncOutcome> {
  const running = inFlight.get(deps.db);
  return running ? enqueue(deps, running) : syncNow(deps);
}
