// Whether each person already answered the invitation of Hoy to turn the daily reminder on, so it does not insist: per
// account on this phone. And whether the phone was ever asked for the permission, which belongs to the phone, not the account.
import { type SecureItem, secureItem } from './secureItem';

const ASKED = secureItem('memora.reminderPermissionAsked');
const itemOf = (userId: number) => secureItem(`memora.reminderInvite.${userId}`);

/** When it cannot be read, it counts as answered: better not to invite than to insist. */
const has = async (item: SecureItem): Promise<boolean> => {
  try {
    return (await item.get()) !== null;
  } catch {
    return true;
  }
};
const mark = async (item: SecureItem): Promise<void> => {
  await item.set('1').catch(() => undefined);
};

export const reminderInviteStore = {
  isAnswered: (userId: number) => has(itemOf(userId)),
  setAnswered: (userId: number) => mark(itemOf(userId)),
  wasPhoneAsked: () => has(ASKED),
  setPhoneAsked: () => mark(ASKED),
};
