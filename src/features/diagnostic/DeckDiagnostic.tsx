// The diagnostic in Detalle del mazo (18), while the person has not started the deck.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { type DiagnosticOffer, readDeckOffer } from './diagnostic';
import { OfferCard } from './OfferCard';

/** The pending diagnostic of a deck; null without one, undefined until it is known. */
export function useDeckOffer(userId: number, deckId: number): DiagnosticOffer | null | undefined {
  const db: SyncDatabase = useSQLiteContext();
  const [offer, setOffer] = useState<DiagnosticOffer | null>();
  useFocusEffect(
    useCallback(() => {
      // Without it, the deck is studied as always.
      const read = () => void readDeckOffer(db, userId, deckId).catch(() => null).then(setOffer);
      read();
      return onSyncFinished(read);
    }, [db, userId, deckId]),
  );
  return offer;
}

export function DeckDiagnostic({ offer, onStart }: { offer: DiagnosticOffer | null | undefined; onStart: () => void }) {
  return offer ? <OfferCard title="Antes de empezar, ¿qué ya sabes?" questions={offer.questions} onStart={onStart} /> : null;
}
