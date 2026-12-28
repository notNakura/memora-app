// Lets code outside the sync engine (the session, Ajustes) ask for a sync without knowing the database: the
// automatic sync of the signed-in user registers itself here. No imports, so the session can use it safely.
type Runner = () => Promise<unknown>;

let runner: Runner | null = null;

/** Called by useAutoSync; returns the function that unregisters it. */
export function registerSyncRunner(run: Runner): () => void {
  runner = run;
  return () => {
    if (runner === run) runner = null;
  };
}

/**
 * Syncs after a change made on the server and resolves when that sync ends. It never rejects: a failed sync
 * must not look like a failed change, and the automatic sync retries it.
 */
export async function requestSync(): Promise<void> {
  try {
    await runner?.();
  } catch {
    // Already logged in sync_log by the engine.
  }
}
