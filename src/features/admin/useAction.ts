// State shared by the actions of the admin screens: the last result with its place on the screen, what is wrong in each
// field and one busy flag. What the screens load is in useLoad.
import { useCallback, useState } from 'react';
import { useResult } from '../../components/Outcome';
import { ApiError } from '../../services/api/client';
import { UNEXPECTED_ERROR } from '../onboarding/joinCode';

type Fields = Record<string, string>;
const NO_FIELDS: Fields = {};

/** The reason of the field when the server checked one, instead of "Revisa los datos marcados.". */
export const errorMessage = (err: unknown) =>
  err instanceof ApiError ? (Object.values(err.fields)[0] ?? err.message) : UNEXPECTED_ERROR;

export function useAction() {
  const [busy, setBusy] = useState(false);
  const { result, show, clear } = useResult();
  const [fields, setFields] = useState<Fields>(NO_FIELDS);

  /** Runs the call; on failure shows the server's Spanish message at that place and returns undefined. */
  const run = useCallback(
    async <T,>(at: string, work: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true);
      clear();
      setFields(NO_FIELDS);
      try {
        return await work();
      } catch (err) {
        show(at, errorMessage(err), 'error');
        if (err instanceof ApiError) setFields(err.fields);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [clear, show],
  );

  /** Why the action of that place failed, for the questions, which say it by themselves. */
  const errorAt = (at: string) => (result?.at === at && result.tone === 'error' ? result.message : null);

  return { busy, result, errorAt, fields, run, show, clear };
}
