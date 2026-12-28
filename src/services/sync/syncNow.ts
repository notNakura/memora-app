// One sync run (docs/07_sincronizacion.md): send pending changes, receive the server's, send the streak, log it in sync_log.
// It never throws: without network the queue stays and the run is logged as failed.
import { ApiError } from '../api/client';
import type { OutgoingChange, SyncApi } from '../api/sync';
import { applyPull } from './applyPull';
import { publishDrafts } from './deckDrafts';
import { type SyncDatabase, withForeignKeysOff } from './database';
import { UPLOAD_TABLES } from './tables';

export type SyncOutcome = {
  result: 'success' | 'partial' | 'failed';
  /** The run failed because there was no connection. */
  offline: boolean;
  sent: number;
  received: number;
  conflicts: number;
  rejected: number;
  /** Spanish messages for the person (suspended or removed institutions). */
  notices: string[];
  /** Spanish message of the error that stopped the run. */
  error?: string;
};

export type SyncDeps = {
  db: SyncDatabase;
  api: SyncApi;
  /** Runs an API call with a valid access token (the session's renew-on-401 helper). */
  call: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  userId: number;
  /** Shown in sync_log.device, e.g. "Android – Memora". */
  device: string;
};

const PUSH_BATCH = 200;

type PendingRow = { change_id: number; table_name: string; record_id: string; operation: string; payload_json: string };

const listeners = new Set<(outcome: SyncOutcome) => void>();
/** Subscribes to every finished run (e.g. to show its notices); returns the unsubscribe function. */
export function onSyncFinished(listener: (outcome: SyncOutcome) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A screen that fails to refresh must not stop the other listeners nor the sync waiting for this one. */
function notify(outcome: SyncOutcome) {
  for (const listener of [...listeners]) {
    try {
      listener(outcome);
    } catch (err) {
      console.error('onSyncFinished listener failed', err);
    }
  }
}

const lastOutcomes = new WeakMap<SyncDatabase, SyncOutcome>();
/** Result of the latest run since the app opened; tells "no connection" from "the server failed". */
export const lastSyncOutcome = (db: SyncDatabase): SyncOutcome | null => lastOutcomes.get(db) ?? null;

async function lastCursor(db: SyncDatabase) {
  const row = await db.getFirstAsync<{ cursor: string }>(
    'SELECT cursor FROM sync_log WHERE cursor IS NOT NULL ORDER BY sync_id DESC LIMIT 1', [],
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

async function sendStreak({ db, api, call, device }: SyncDeps, outcome: SyncOutcome) {
  const pending = await db.getAllAsync<PendingRow>(
    "SELECT * FROM pending_change WHERE table_name = 'streak' AND rejected_reason IS NULL ORDER BY change_id", [],
  );
  if (!pending.length) return;
  const changes = pending.map(
    (p): OutgoingChange => ({ id: p.change_id, table: 'streak', op: 'insert', recordId: p.record_id, payload: JSON.parse(p.payload_json) }),
  );
  const { results, conflicts } = await call((token) => api.push(token, { device, changes }));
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

async function run(deps: SyncDeps): Promise<SyncOutcome> {
  const { db, api, call } = deps;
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
  try {
    // Rejected changes stay queued with their reason but are not sent again; the decks not published yet go after the
    // pull below.
    const pending = await db.getAllAsync<PendingRow>(
      `SELECT change_id, table_name, record_id, operation, payload_json FROM pending_change
        WHERE rejected_reason IS NULL AND table_name IN (${SENT_FIRST.map(() => '?').join(', ')})
        ORDER BY change_id`,
      SENT_FIRST,
    );
    for (let i = 0; i < pending.length; i += PUSH_BATCH) {
      const batch = pending.slice(i, i + PUSH_BATCH);
      const changes: OutgoingChange[] = batch.map((p) => ({
        id: p.change_id,
        table: p.table_name,
        op: p.operation as OutgoingChange['op'],
        recordId: p.record_id,
        payload: JSON.parse(p.payload_json),
      }));
      const response = await call((token) => api.push(token, { device: deps.device, changes }));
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
      const since = cursor ?? (await lastCursor(db));
      const pull = await call((token) => api.pull(token, since));
      const applied = await applyPull(db, pull, deps.userId);
      outcome.received += applied.received;
      applied.notices.forEach((notice) => notices.add(notice));
      cursor = pull.cursor;
    };
    await receive();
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
    outcome.result = outcome.sent > 0 || cursor ? 'partial' : 'failed';
    outcome.error = err instanceof Error ? err.message : String(err);
  }
  outcome.notices = [...notices];
  await log(db, deps, outcome, cursor);
  return outcome;
}

const inFlight = new WeakMap<SyncDatabase, Promise<SyncOutcome>>();
/** Run asked with syncAfterChange that starts when the current one ends. */
const queued = new WeakMap<SyncDatabase, Promise<SyncOutcome>>();

/** A run is in progress or about to start. In an onSyncFinished listener, the finished run no longer counts. */
export const isSyncing = (db: SyncDatabase) => inFlight.has(db) || queued.has(db);

/**
 * Pushes then pulls; one run at a time per database (a second call while one runs gets the same result).
 * Never throws.
 */
export function syncNow(deps: SyncDeps): Promise<SyncOutcome> {
  const running = inFlight.get(deps.db);
  if (running) return running;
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
      inFlight.delete(deps.db);
      lastOutcomes.set(deps.db, outcome);
      notify(outcome);
      return outcome;
    });
  inFlight.set(deps.db, promise);
  return promise;
}

/**
 * Sync after a change made on the server (joining or leaving a section): a run already in progress may have
 * read the server before the change, so this one waits for it and runs again. Never throws.
 */
export function syncAfterChange(deps: SyncDeps): Promise<SyncOutcome> {
  const running = inFlight.get(deps.db);
  if (!running) return syncNow(deps);
  const waiting = queued.get(deps.db);
  if (waiting) return waiting;
  const next = running.then(() => {
    queued.delete(deps.db);
    return syncNow(deps);
  });
  queued.set(deps.db, next);
  return next;
}
