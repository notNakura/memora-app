// Deck routes of memora-api (src/decks/decks.routes.ts): what the person can see in the active institution, which
// travels in the path. The decks the person studies are read from the local database instead.
import { ApiError, NETWORK_ERROR_MESSAGE, request } from './client';

/** A covered zone of an image: from 0 to 1 in proportion to the image as it is seen, from its top left corner. */
export type Zone = { x: number; y: number; width: number; height: number; text: string };
/** Only the image cards have them. Optional so an older server still works. */
export type Pictured = { imageId?: string | null; zones?: Zone[] };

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

export type DeckDetail = CatalogDeck & {
  sourceDeckId: number | null;
  /** Null without an endorsement, or when the teacher chose not to show their name. */
  endorsedBy: string | null;
  /** In order; cards without a unit come last, with null unitId, number and name. */
  units: { unitId: number | null; number: number | null; name: string | null; cardCount: number }[];
  preview: ({ cardId: number; type: string; front: string; back: string } & Pictured)[];
};

export type CardInput = {
  type: 'basic' | 'cloze' | 'ordering' | 'image_occlusion';
  unitId: number | null;
  front: string;
  /** Not in an image card, whose answer is the text of its zones; nor `options`. */
  back?: string;
  options?: { text: string; isCorrect: boolean }[];
  /** Only in an image card, which needs both. */
  imageId?: string;
  zones?: Zone[];
};
/** Without a subject it is a personal deck: always `private`, and its cards have no unit. */
export type DeckInput = { subjectId: number | null; name: string; visibility: CatalogDeck['visibility']; cards: CardInput[] };

/** Only what is sent changes. A card with cardId replaces that card whole, without it is added. */
export type DeckPatch = Partial<Pick<DeckInput, 'name' | 'visibility'>> & {
  cards?: (CardInput & { cardId?: number })[];
  deletedCardIds?: number[];
};

/** Where the decks of an institution are, or the personal ones of the account (null), which no institution can reach. */
export const homeOf = (institutionId: number | null) => (institutionId === null ? '/me' : `/institutions/${institutionId}`);

/** The personal decks have no list, detail nor copy: all of them are on the phone. */
export const decksApi = {
  list(accessToken: string, institutionId: number, { q, before }: CatalogQuery) {
    const params = [...(q ? [`q=${encodeURIComponent(q)}`] : []), ...(before === null ? [] : [`before=${before}`])];
    const query = params.length ? `?${params.join('&')}` : '';
    return request<CatalogPage>(`/institutions/${institutionId}/decks${query}`, { token: accessToken });
  },
  detail: (accessToken: string, institutionId: number, deckId: number) =>
    request<{ deck: DeckDetail }>(`/institutions/${institutionId}/decks/${deckId}`, { token: accessToken }),
  /** `clientId` is generated once per deck: repeating it returns the deck already created. The author's cards start as new. */
  create: (accessToken: string, institutionId: number | null, input: DeckInput & { clientId: string }) =>
    request<{ deck: { deckId: number } }>(`${homeOf(institutionId)}/decks`, { method: 'POST', body: input, token: accessToken }),
  update: (accessToken: string, institutionId: number | null, deckId: number, patch: DeckPatch) =>
    request<{ deck: { deckId: number } }>(`${homeOf(institutionId)}/decks/${deckId}`, { method: 'PATCH', body: patch, token: accessToken }),
  delete: (accessToken: string, institutionId: number | null, deckId: number) =>
    request<void>(`${homeOf(institutionId)}/decks/${deckId}`, { method: 'DELETE', token: accessToken }),
  /** `clientId` is generated once per copy: repeating it returns the copy already made. */
  copy: (accessToken: string, institutionId: number, deckId: number, clientId: string) =>
    request<{ deck: { deckId: number } }>(`/institutions/${institutionId}/decks/${deckId}/copy`, {
      method: 'POST',
      body: { clientId },
      token: accessToken,
    }),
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
