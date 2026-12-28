// Free practice of a deck or one of its units (CU-20), with the review session (9) and Expo Router.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo } from 'react';
import type { Rating } from '../../services/review';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { shuffled } from '../review/cardContent';
import { ReviewScreen } from '../review/ReviewScreen';
import { useReviewSession } from '../review/useReviewSession';
import { PracticeEnd } from './PracticeEnd';
import { type PracticeScope, readPracticeCards } from './practiceCards';

const ID = /^[1-9]\d{0,9}$/;

export function PracticeRoute() {
  const { user, activeInstitutionId } = useSession();
  const { deckId, unit = 'all' } = useLocalSearchParams<{ deckId: string; unit?: string }>();
  const isStudent = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) !== null : false;
  if (!user || !isStudent || !ID.test(deckId ?? '') || !(unit === 'all' || unit === 'none' || ID.test(unit))) return null;
  const chosen = unit === 'all' || unit === 'none' ? unit : Number(unit);
  return <Practice key={`${deckId}:${unit}`} studentId={user.id} deckId={Number(deckId)} unit={chosen} />;
}

function Practice({ studentId, deckId, unit }: PracticeScope) {
  const db: SyncDatabase = useSQLiteContext();
  const router = useRouter();
  const practice = useMemo(() => {
    const ratings: Rating[] = [];
    return {
      source: 'practice' as const,
      ratings,
      /** Each card once; a new round starts when none is done yet. */
      load: async (_now: Date, done: number) => {
        if (done > 0) return [];
        ratings.length = 0;
        return shuffled(await readPracticeCards(db, { studentId, deckId, unit }));
      },
      onSaved: (rating: Rating) => void ratings.push(rating),
    };
  }, [db, studentId, deckId, unit]);
  const session = useReviewSession(db, studentId, practice);
  // Every answer is already on the phone; leaving sends them without waiting for the next automatic sync.
  useEffect(() => () => void requestSync(), []);
  const { state } = session;
  const withoutImage = 'withoutImage' in state ? state.withoutImage : 0;
  const exit = () => (router.canGoBack() ? router.back() : router.replace(`/deck/${deckId}` as Href));
  return (
    <ReviewScreen
      practice
      session={session}
      onExit={exit}
      end={<PracticeEnd ratings={practice.ratings} withoutImage={withoutImage} onAgain={() => void session.startOver()} onExit={exit} />}
    />
  );
}
