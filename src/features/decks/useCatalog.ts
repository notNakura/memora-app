// Institución tab of Mazos (17): the institution's decks, asked to the server page by page. It needs a connection.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import type { CatalogDeck, CatalogPage, CatalogQuery } from '../../services/api/decks';
import { errorMessage } from '../teacher/texts';

export type LoadCatalog = (query: CatalogQuery) => Promise<CatalogPage>;

export const CATALOG_OFFLINE =
  'Para ver los mazos de tu institución necesitas conexión a internet. Tus mazos asignados y propios siguen disponibles sin conexión.';
/** Pause in the typing before searching. */
export const SEARCH_DELAY_MS = 400;

type CatalogState = {
  decks: CatalogDeck[];
  nextBefore: number | null;
  /** 'first': a new search, without decks yet. 'more': the next page. */
  loading: 'first' | 'more' | null;
  error: string | null;
};

const messageOf = (err: unknown) => (err instanceof ApiError && err.code === 'NETWORK' ? CATALOG_OFFLINE : errorMessage(err));

export function useCatalog(load: LoadCatalog) {
  const [text, setText] = useState('');
  const [state, setState] = useState<CatalogState>({ decks: [], nextBefore: null, loading: 'first', error: null });
  const latest = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const q = text.trim();

  const loadPage = useCallback(async (query: string, before: number | null, shown: CatalogDeck[]) => {
    const id = ++latest.current;
    setState({ decks: shown, nextBefore: before, loading: before === null ? 'first' : 'more', error: null });
    try {
      const page = await loadRef.current({ q: query, before });
      if (id !== latest.current) return;
      setState({ decks: [...shown, ...page.decks], nextBefore: page.nextBefore, loading: null, error: null });
    } catch (err) {
      if (id === latest.current) setState({ decks: shown, nextBefore: before, loading: null, error: messageOf(err) });
    }
  }, []);

  const opened = useRef(false);
  useEffect(() => {
    // An answer to the previous search is no longer wanted.
    latest.current += 1;
    setState({ decks: [], nextBefore: null, loading: 'first', error: null });
    const timer = setTimeout(
      () => {
        opened.current = true;
        void loadPage(q, null, []);
      },
      opened.current ? SEARCH_DELAY_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [q, loadPage]);

  /** Next page, or the page that failed. */
  const loadNext = useCallback(() => void loadPage(q, state.nextBefore, state.decks), [loadPage, q, state.nextBefore, state.decks]);

  return { ...state, text, setText, q, loadNext };
}
