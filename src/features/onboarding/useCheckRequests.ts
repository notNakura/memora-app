import { authApi } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import { useSession } from '../auth/session';

/** «Actualizar» of the requests sent: reads the person again. Resolves to false when it could not be asked. */
export function useCheckRequests() {
  const { withAccess, applyUser } = useSession();
  return async (): Promise<boolean> => {
    try {
      const { user } = await withDeadline(withAccess((token) => authApi.me(token)));
      await applyUser(user);
      return true;
    } catch {
      return false;
    }
  };
}
