// Double of expo-notifications: a phone that keeps what is scheduled on it (tests only).
import { useEffect, useState } from 'react';

type Request = { identifier: string; content: { title: string; body: string; data: Record<string, unknown> }; trigger: Record<string, unknown> };
type Response = { notification: { request: { content: { data: Record<string, unknown> } } } };
type Handler = { handleNotification: () => Promise<{ shouldShowBanner: boolean }> };

const ALLOWED = { status: 'granted', canAskAgain: true };
export const ASKABLE = { status: 'undetermined', canAskAgain: true };
/** Android 13 or later: before anybody is asked, and also after the first no. */
export const ANDROID_ASKABLE = { status: 'denied', canAskAgain: true };
export const BLOCKED = { status: 'denied', canAskAgain: false };

export const phone = {
  permission: ALLOWED,
  /** What the person answers when they are asked. */
  answer: ALLOWED,
  asked: 0,
  scheduled: new Map<string, Request>(),
  /** Every change made to what is scheduled. */
  changes: 0,
  dismissed: 0,
  handler: null as Handler | null,
  touched: null as Response | null,
  listeners: new Set<() => void>(),
  reset() {
    Object.assign(phone, { permission: ALLOWED, answer: ALLOWED, asked: 0, changes: 0, dismissed: 0, handler: null, touched: null });
    phone.scheduled.clear();
  },
  touch(data: Record<string, unknown> | null) {
    phone.touched = data && { notification: { request: { content: { data } } } };
    phone.listeners.forEach((listener) => listener());
  },
  list: () => [...phone.scheduled.values()],
};

export const notificationsDouble = {
  AndroidImportance: { NONE: 2, DEFAULT: 5 },
  SchedulableTriggerInputTypes: { CALENDAR: 'calendar', DATE: 'date' },
  setNotificationChannelAsync: async () => null,
  getNotificationChannelAsync: async () => null,
  getPermissionsAsync: async () => phone.permission,
  requestPermissionsAsync: async () => {
    phone.asked += 1;
    phone.permission = phone.answer;
    return phone.answer;
  },
  getAllScheduledNotificationsAsync: async () => phone.list(),
  scheduleNotificationAsync: async (request: Request) => {
    phone.changes += 1;
    phone.scheduled.set(request.identifier, request);
    return request.identifier;
  },
  cancelScheduledNotificationAsync: async (id: string) => {
    phone.changes += 1;
    phone.scheduled.delete(id);
  },
  dismissAllNotificationsAsync: async () => void (phone.dismissed += 1),
  setNotificationHandler: (handler: Handler | null) => void (phone.handler = handler),
  clearLastNotificationResponse: () => phone.touch(null),
  useLastNotificationResponse: () => {
    const [response, setResponse] = useState(phone.touched);
    useEffect(() => {
      const listener = () => setResponse(phone.touched);
      phone.listeners.add(listener);
      return () => void phone.listeners.delete(listener);
    }, []);
    return response;
  },
};
