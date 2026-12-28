// The diagnostic in Detalle del mazo (18), while the person has not started the deck.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { type DiagnosticOffer, readDeckOffer } from './diagnostic';
import { OfferCard } from './OfferCard';

export function DeckDiagnostic({ userId, deckId, onStart }: { userId: number; deckId: number; onStart: () => void }) {
  const db: SyncDatabase = useSQLiteContext();
  const [offer, setOffer] = useState<DiagnosticOffer | null>(null);
  useFocusEffect(
    useCallback(() => {
      // Without it, the deck is studied as always.
      const read = () => void readDeckOffer(db, userId, deckId).catch(() => null).then(setOffer);
      read();
      return onSyncFinished(read);
    }, [db, userId, deckId]),
  );
  return offer ? <OfferCard title="Antes de empezar, ¿qué ya sabes?" questions={offer.questions} onStart={onStart} /> : null;
}
