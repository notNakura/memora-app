// The web build (development only) has no reminders.
import type { Permission, ReminderData } from './device';

export const readPermission = async (): Promise<Permission> => 'unavailable';
export const askPermission = readPermission;
export const wasNeverAsked = async () => false;
export const onPermissionAsked = () => () => undefined;
export const scheduledIds = async (): Promise<string[]> => [];
export const cancel = async () => undefined;
export const dismissShown = async () => undefined;
export const schedule = async () => undefined;
export const onArrival = () => () => undefined;
export const useTouched = (): ReminderData | null => null;
export const forgetTouched = () => undefined;
