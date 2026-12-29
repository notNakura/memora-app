// Loading and action state shared by the admin screens: one error message, what is wrong in each field and one busy flag.
import { useCallback, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { UNEXPECTED_ERROR } from '../onboarding/joinCode';

type Fields = Record<string, string>;
const NO_FIELDS: Fields = {};

/** The reason of the field when the server checked one, instead of "Revisa los datos marcados.". */
export const errorMessage = (err: unknown) =>
  err instanceof ApiError ? (Object.values(err.fields)[0] ?? err.message) : UNEXPECTED_ERROR;

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Fields>(NO_FIELDS);

  /** Runs the call; on failure keeps the server's Spanish message and returns undefined. */
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setFields(NO_FIELDS);
    try {
      return await work();
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError) setFields(err.fields);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  /** So a question that opens does not show why something else failed. */
  const clearError = useCallback(() => setError(null), []);

  return { busy, error, fields, run, clearError };
}
