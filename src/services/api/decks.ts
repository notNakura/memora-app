// Deck routes of memora-api (src/decks/decks.routes.ts): what the person can see in the active institution, which
// travels in the path. The decks the person studies are read from the local database instead.
import { ApiError, NETWORK_ERROR_MESSAGE, request } from './client';

export type CatalogDeck = {
  deckId: number;
  name: string;
  description: string | null;
  visibility: 'private' | 'section' | 'institution';
  subject: { subjectId: number; name: string };
  /** Null when the author chose not to show it. */
  authorName: string | null;
  isOwn: boolean;
  cardCount: number;
  isEndorsed: boolean;
};

export type CatalogPage = {
  decks: CatalogDeck[];
  /** `before` of the next page, or null on the last one. */
  nextBefore: number | null;
};
export type CatalogQuery = { q: string; before: number | null };

export const decksApi = {
  list(accessToken: string, institutionId: number, { q, before }: CatalogQuery) {
    const params = [...(q ? [`q=${encodeURIComponent(q)}`] : []), ...(before === null ? [] : [`before=${before}`])];
    const query = params.length ? `?${params.join('&')}` : '';
    return request<CatalogPage>(`/institutions/${institutionId}/decks${query}`, { token: accessToken });
  },
};

export type DecksApi = typeof decksApi;

export const API_WAIT_MS = 20_000;

/** A connection that never answers counts as no connection, so no screen loads forever. */
export function withDeadline<T>(work: Promise<T>, ms = API_WAIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE)), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}
