// The phone's own notifications (expo-notifications), scheduled on the phone: no server, no push tokens. The rest of the
// application only knows this file; the web build uses device.web.ts, which does nothing.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { reminderInviteStore } from '../../services/reminderInviteStore';
import type { Reminder } from './upcoming';

/** askable: the phone still shows its own question. blocked: only its settings can change it. unavailable: there are no reminders here. */
export type Permission = 'granted' | 'askable' | 'blocked' | 'unavailable';
/** What a reminder keeps to know what to open. */
export type ReminderData = Pick<Reminder, 'userId' | 'path' | 'institutionId'>;

const CHANNEL = 'review-reminders';

/** Android shows nothing, not even its question, without a channel. It does nothing on iOS or when it already exists. */
const createChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Recordatorio diario', importance: Notifications.AndroidImportance.DEFAULT });

// `granted` does not tell when the person turned the notifications of the application off on Android; `status` does.
async function read(answer: Promise<Notifications.NotificationPermissionsStatus>): Promise<Permission> {
  try {
    const permission = await answer;
    if (!permission) return 'unavailable';
    if (permission.status !== 'granted') return permission.canAskAgain ? 'askable' : 'blocked';
    const channel = Platform.OS === 'android' ? await Notifications.getNotificationChannelAsync(CHANNEL) : null;
    return channel?.importance === Notifications.AndroidImportance.NONE ? 'blocked' : 'granted';
  } catch {
    return 'unavailable';
  }
}

export const readPermission = () => read(Notifications.getPermissionsAsync());
/** Android answers the same before anybody is asked and after a first no, so the phone keeps whether it was asked. */
export const wasNeverAsked = async () => (await readPermission()) === 'askable' && !(await reminderInviteStore.wasPhoneAsked());

let onAsked: () => void = () => undefined;
/** `listener` runs when the person has answered the question of the phone. */
export function onPermissionAsked(listener: () => void): () => void {
  onAsked = listener;
  return () => {
    if (onAsked === listener) onAsked = () => undefined;
  };
}

export async function askPermission(): Promise<Permission> {
  await createChannel().catch(() => undefined);
  await reminderInviteStore.setPhoneAsked();
  const permission = await read(Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }));
  onAsked();
  return permission;
}

export const scheduledIds = async () => (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier);
export const cancel = (id: string) => Notifications.cancelScheduledNotificationAsync(id);
/** Takes away the ones already shown. */
export const dismissShown = () => Notifications.dismissAllNotificationsAsync();

export async function schedule({ id, at, title, body, userId, path, institutionId }: Reminder): Promise<void> {
  await createChannel();
  const data: ReminderData = { userId, path, institutionId };
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    // The sound set on the phone; without it an iPhone is silent.
    content: { title, body, data, sound: 'default' },
    trigger:
      Platform.OS === 'ios'
        ? // The time on the clock, so it follows the phone to another time zone. Android only takes a moment.
          {
            type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
            year: at.getFullYear(),
            month: at.getMonth() + 1,
            day: at.getDate(),
            hour: at.getHours(),
            minute: at.getMinutes(),
            repeats: false,
          }
        : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
}

/** Decides whether a reminder that arrives with the application open is shown. */
export function onArrival(isWanted: () => Promise<boolean>): () => void {
  Notifications.setNotificationHandler({
    handleNotification: async () => {
      const shown = await isWanted().catch(() => false);
      return { shouldShowBanner: shown, shouldShowList: shown, shouldPlaySound: shown, shouldSetBadge: false };
    },
  });
  return () => Notifications.setNotificationHandler(null);
}

/** The reminder the person touched, also the one that opened the application; null once it is forgotten. */
export function useTouched(): ReminderData | null {
  const data = Notifications.useLastNotificationResponse()?.notification.request.content.data;
  return typeof data?.path === 'string' ? (data as ReminderData) : null;
}
export const forgetTouched = () => Notifications.clearLastNotificationResponse();
