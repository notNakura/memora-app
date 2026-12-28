// Whether each person already answered the invitation of Hoy to turn the daily reminder on, so it does not insist. Kept
// per account on this phone, like the permission it asks for.
import { secureItem } from './secureItem';

const itemOf = (userId: number) => secureItem(`memora.reminderInvite.${userId}`);

export const reminderInviteStore = {
  /** When it cannot be read, it counts as answered: better not to invite than to insist. */
  isAnswered: async (userId: number): Promise<boolean> => {
    try {
      return (await itemOf(userId).get()) !== null;
    } catch {
      return true;
    }
  },
  setAnswered: (userId: number): Promise<void> => itemOf(userId).set('1').catch(() => undefined),
};
