// Keeps what is not saved when the app leaves the foreground: the phone may close it there without telling. The copy only
// lives while there is something unsaved: what the person gives up is taken off the phone too.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { DeckForm } from './deckForm';

type Options = {
  /** What is written and not saved; null when there is nothing, undefined while it is being saved. */
  unsaved: () => DeckForm | null | undefined;
  write: (form: DeckForm) => Promise<void>;
  /** Leaves the phone as it was before the copy. */
  undo: () => Promise<void>;
};

export function useSafetyCopy(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  /** One at a time and in order: an older copy must not replace what is saved next. */
  const last = useRef<Promise<void>>(Promise.resolve());
  const copied = useRef(false);
  /** The person left without saving: nothing else is kept. */
  const over = useRef(false);

  const update = useCallback((create: boolean) => {
    const form = over.current ? undefined : latest.current.unsaved();
    if (form === undefined) return;
    const work = async () => {
      if (form && (create || copied.current)) {
        await latest.current.write(form);
        copied.current = true;
      } else if (copied.current) {
        await latest.current.undo();
        copied.current = false;
      }
    };
    // Nobody is looking: when it cannot be kept, the form is still open and says why when the person saves.
    last.current = last.current.then(work).catch(() => undefined);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') update(true);
    });
    return () => subscription.remove();
  }, [update]);

  return {
    /** Before opening another application, which may make the phone close this one. */
    keep: useCallback(() => {
      update(true);
      return last.current;
    }, [update]),
    /** After giving up a card half written: the copy, if there is one, no longer has it. */
    refresh: useCallback(() => update(false), [update]),
    /** Saves what the person asked to save, instead of the copy. */
    replace: async (save: () => Promise<void>) => {
      await last.current;
      await save();
      copied.current = false;
    },
    /** The person leaves without saving. */
    discard: async () => {
      over.current = true;
      await last.current;
      await latest.current.undo();
    },
  };
}
