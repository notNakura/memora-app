// Reportes y tarjetas problemáticas (29) connected to the session and Expo Router. Apart from routes.tsx, which the deck
// screens use.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { ApiError } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import { type Reports, reportsApi } from '../../services/api/reports';
import { useSession } from '../auth/session';
import { useOpenOnce } from '../decks/routes';
import { useDeckScope } from '../decks/useDeckScope';
import { LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { useVisits } from '../shell/useVisits';
import { toId } from '../teacher/routes';
import { ReportsScreen } from './ReportsScreen';
import { useDismiss } from './useDismiss';

export const OFFLINE = 'Los reportes se atienden con conexión a internet. Revísala e intenta de nuevo.';

/** `card` is the one of the notice that opened it («reportes?tarjeta=» of the server). */
export function ReportsRoute() {
  const scope = useDeckScope();
  const wanted = toId(useLocalSearchParams<{ card?: string }>().card);
  // The personal decks have no reports.
  if (!scope || scope.institutionId === null) return null;
  return <LoadedReports key={`${scope.institutionId}:${wanted}`} role={scope.role} institutionId={scope.institutionId} wanted={wanted} />;
}

type LoadedProps = { institutionId: number; role: string; wanted: number | null };

function LoadedReports({ institutionId, role, wanted }: LoadedProps) {
  const router = useRouter();
  const open = useOpenOnce();
  const { withAccess } = useSession();
  const run = async <T,>(call: (token: string) => Promise<T>): Promise<T> => {
    try {
      return await withDeadline(withAccess(call));
    } catch (err) {
      throw err instanceof ApiError && err.code === 'NETWORK' ? new ApiError(0, 'NETWORK', OFFLINE) : err;
    }
  };
  // Back from correcting a card, its reports are closed.
  const { state, outdated, reload, refresh, setData } = useLoad(() => run((t) => reportsApi.list(t, institutionId)), useVisits());
  const data: Reports = state.status === 'ready' ? state.data : { reports: [], problemCards: [] };
  const dismissal = useDismiss({
    data,
    dismiss: ({ cardId, lastReportId }, response) =>
      run((t) => reportsApi.dismiss(t, institutionId, cardId, { lastReportId, ...(response && { response }) })),
    onChange: setData,
    onRefresh: () => void refresh(),
  });
  return (
    <TeacherFrame title="Reportes" onBack={() => (router.canGoBack() ? router.back() : router.replace(`/${role}/decks` as Href))}>
      <LoadGate state={state} onRetry={reload}>
        {() => (
          <ReportsScreen
            data={data}
            wanted={wanted}
            dismissal={dismissal}
            outdated={outdated}
            onRefresh={() => void refresh()}
            onCorrect={(deckId, cardId) => {
              // Coming back, it would seem to be about the correction.
              dismissal.clearMessage();
              open(`/deck/${deckId}/edit?card=${cardId}` as Href);
            }}
          />
        )}
      </LoadGate>
    </TeacherFrame>
  );
}
