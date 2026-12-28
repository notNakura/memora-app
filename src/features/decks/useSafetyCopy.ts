// Keeps what is not saved when the app leaves the foreground: the phone may close it there without telling.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { DeckForm } from './deckForm';

/** `unsaved`: what is written and not saved, or null. */
export function useSafetyCopy(unsaved: () => DeckForm | null, write: (form: DeckForm) => Promise<void>) {
  const latest = useRef({ unsaved, write });
  latest.current = { unsaved, write };
  const last = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const form = state === 'active' ? null : latest.current.unsaved();
      // Nobody is looking: when it cannot be kept, the form is still open and says why when the person saves.
      if (form) last.current = last.current.then(() => latest.current.write(form)).catch(() => undefined);
    });
    return () => subscription.remove();
  }, []);
  /** Resolves when no copy is being written: an older one must not replace what is saved next. */
  return () => last.current;
}
