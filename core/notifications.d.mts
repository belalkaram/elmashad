import type { PermissionSet } from './permissions.mjs';

export type NotificationMode = 'off' | 'list' | 'push';
export type NotificationGroupId = 'sales' | 'stock' | 'cash';

export interface NotificationType {
  id: string;
  group: NotificationGroupId;
  ar: string;
  en: string;
  needs: [resource: string, action: string];
  feature?: string;
  url: string;
  mode: NotificationMode;
}

export interface NotificationPrefs {
  modes: Record<string, NotificationMode>;
  quiet: { from: string; to: string } | null;
  /** Also notify the device the operation was done on. */
  ownDevice: boolean;
}

export const NOTIFICATION_MODES: NotificationMode[];
export const NOTIFICATION_TYPES: NotificationType[];
export const NOTIFICATION_GROUPS: { id: NotificationGroupId; ar: string; en: string }[];
export const NOTIFICATION_TYPE_BY_ID: Map<string, NotificationType>;
export function typesForPermissions(permissions: PermissionSet | null | undefined): NotificationType[];
export function featureOf(type: NotificationType): string;
export function modeOf(prefs: NotificationPrefs | null | undefined, type: NotificationType): NotificationMode;
export function sanitizePrefs(input: unknown): NotificationPrefs;
export function isQuietNow(prefs: NotificationPrefs | null | undefined, now?: Date): boolean;
