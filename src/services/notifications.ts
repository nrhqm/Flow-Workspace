import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type {
  NotificationEventSpec,
  ScheduledReminderSpec,
} from '../utils/notificationEngine';

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'flow_workspace_alerts';
const SEEN_STORAGE_PREFIX = 'flow_notif_seen_v1:';
const REMINDER_IDS_STORAGE_PREFIX = 'flow_notif_reminders_v1:';
const ENABLED_PREF_KEY = 'flow_notif_enabled_v1';

export type NotificationTapPayload = Pick<
  NotificationEventSpec,
  'targetView' | 'taskId' | 'taskDate' | 'chatId' | 'kind'
>;

export type ForegroundBannerPayload = NotificationEventSpec;

export type NotificationPermissionSummary = 'granted' | 'denied' | 'prompt' | 'unsupported';

const localMutationSuppress = new Map<string, number>();
const webScheduledTimers = new Map<number, number>();
let channelReady = false;

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getNotificationsEnabledPref(): boolean {
  try {
    const val = window.localStorage.getItem(ENABLED_PREF_KEY);
    return val !== 'false';
  } catch {
    return true;
  }
}

export function setNotificationsEnabledPref(enabled: boolean): void {
  try {
    window.localStorage.setItem(ENABLED_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage limits
  }
}

/**
 * Marks a local user mutation for 12s so the originating device does not notify itself.
 */
export function markLocalMutation(mutationKey: string): void {
  const now = Date.now();
  localMutationSuppress.set(mutationKey, now + 12_000);
  if (localMutationSuppress.size > 100) {
    for (const [k, exp] of localMutationSuppress.entries()) {
      if (exp < now) localMutationSuppress.delete(k);
    }
  }
}

export function isLocalMutationSuppressed(mutationKey: string): boolean {
  const exp = localMutationSuppress.get(mutationKey);
  if (!exp) return false;
  if (Date.now() > exp) {
    localMutationSuppress.delete(mutationKey);
    return false;
  }
  return true;
}

function loadSeenKeys(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v) => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenKey(uid: string, dedupKey: string): boolean {
  const seen = loadSeenKeys(uid);
  if (seen.has(dedupKey)) return false;
  seen.add(dedupKey);
  const arr = Array.from(seen);
  const trimmed = arr.length > 250 ? arr.slice(arr.length - 250) : arr;
  try {
    window.localStorage.setItem(`${SEEN_STORAGE_PREFIX}${uid}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage limits
  }
  return true;
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (!isNativeAndroid() || channelReady) return;
  try {
    await LocalNotifications.createChannel({
      id: ANDROID_NOTIFICATION_CHANNEL_ID,
      name: 'Flow Workspace Alerts',
      description: 'Schedules, task reminders, activity updates, and incoming messages',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#435DF9',
    });
    channelReady = true;
  } catch {
    // keep channelReady false to retry later if bridge not ready
  }
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionSummary> {
  if (isNativeAndroid()) {
    try {
      const res = await LocalNotifications.checkPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unsupported';
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  }

  return 'unsupported';
}

export async function requestAppNotificationPermission(): Promise<NotificationPermissionSummary> {
  if (isNativeAndroid()) {
    try {
      await ensureAndroidNotificationChannel();
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      const req = await LocalNotifications.requestPermissions();
      if (req.display === 'granted') return 'granted';
      if (req.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unsupported';
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
      const result = await Notification.requestPermission();
      return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt';
    } catch {
      return 'unsupported';
    }
  }

  return 'unsupported';
}

export async function getExactAlarmSettingState(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!isNativeAndroid()) return 'unsupported';
  try {
    const res = await LocalNotifications.checkExactNotificationSetting();
    return res.exact_alarm === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function openExactAlarmSettings(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!isNativeAndroid()) return 'unsupported';
  try {
    const res = await LocalNotifications.changeExactNotificationSetting();
    return res.exact_alarm === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

async function showBrowserOrSwNotification(
  title: string,
  body: string,
  tag: string,
  extra: NotificationTapPayload
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/favicon-32x32.png',
          tag,
          data: extra,
        });
        return;
      }
    }
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
  } catch {
    // ignore browser notification failures
  }
}

export async function dispatchWorkspaceNotification(
  uid: string,
  spec: NotificationEventSpec,
  onForegroundBanner?: (payload: ForegroundBannerPayload) => void
): Promise<boolean> {
  if (!uid || !getNotificationsEnabledPref()) return false;
  if (!saveSeenKey(uid, spec.dedupKey)) return false;

  const extra: NotificationTapPayload = {
    kind: spec.kind,
    targetView: spec.targetView,
    taskId: spec.taskId,
    taskDate: spec.taskDate,
    chatId: spec.chatId,
  };

  if (isNativeAndroid()) {
    try {
      await ensureAndroidNotificationChannel();
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === 'granted') {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: spec.id,
              title: spec.title,
              body: spec.body,
              largeBody: spec.body,
              channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
              smallIcon: 'ic_stat_flow',
              iconColor: '#435DF9',
              autoCancel: true,
              extra,
            },
          ],
        });
      }
    } catch {
      // fall through cleanly to foreground banner
    }
  } else if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    await showBrowserOrSwNotification(spec.title, spec.body, spec.dedupKey, extra);
  } else {
    // Also dispatch OS notification on web desktop/mobile if permission granted and in-app tab differs
    await showBrowserOrSwNotification(spec.title, spec.body, spec.dedupKey, extra);
  }

  if (
    onForegroundBanner &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible'
  ) {
    onForegroundBanner(spec);
  }

  return true;
}

export async function syncUpcomingTaskReminders(
  uid: string,
  reminders: ScheduledReminderSpec[],
  onForegroundBanner?: (payload: ForegroundBannerPayload) => void
): Promise<void> {
  if (!uid) return;
  const enabled = getNotificationsEnabledPref();
  const storageKey = `${REMINDER_IDS_STORAGE_PREFIX}${uid}`;

  let previousIds: number[] = [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        previousIds = parsed.filter((id) => typeof id === 'number');
      }
    }
  } catch {
    previousIds = [];
  }

  // Clear in-tab web timers
  for (const timerId of webScheduledTimers.values()) {
    window.clearTimeout(timerId);
  }
  webScheduledTimers.clear();

  if (isNativeAndroid()) {
    try {
      await ensureAndroidNotificationChannel();
      if (previousIds.length > 0) {
        await LocalNotifications.cancel({
          notifications: previousIds.map((id) => ({ id })),
        });
      }

      if (!enabled || reminders.length === 0) {
        window.localStorage.setItem(storageKey, JSON.stringify([]));
        return;
      }

      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        return;
      }

      await LocalNotifications.schedule({
        notifications: reminders.map((item) => ({
          id: item.id,
          title: item.title,
          body: item.body,
          largeBody: item.body,
          channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
          smallIcon: 'ic_stat_flow',
          iconColor: '#435DF9',
          autoCancel: true,
          schedule: {
            at: new Date(item.triggerAtMs),
            allowWhileIdle: true,
          },
          extra: {
            kind: 'upcoming_task_reminder',
            targetView: 'today',
            taskId: item.taskId,
            taskDate: item.taskDate,
          } satisfies NotificationTapPayload,
        })),
      });

      window.localStorage.setItem(
        storageKey,
        JSON.stringify(reminders.map((item) => item.id))
      );
    } catch {
      // keep previous IDs safe
    }
    return;
  }

  // Web / PWA fallback timers (only within 24 hours so setTimeout doesn't overflow 32-bit int delay)
  if (!enabled) return;
  const now = Date.now();
  const maxDelayMs = 24 * 60 * 60 * 1000;
  for (const item of reminders) {
    const delay = item.triggerAtMs - now;
    if (delay > 1_000 && delay <= maxDelayMs) {
      const timer = window.setTimeout(() => {
        const spec: NotificationEventSpec = {
          id: item.id,
          dedupKey: `fired:${item.key}`,
          kind: 'upcoming_task_reminder',
          title: item.title,
          body: item.body,
          targetView: 'today',
          taskId: item.taskId,
          taskDate: item.taskDate,
        };
        void dispatchWorkspaceNotification(uid, spec, onForegroundBanner);
      }, delay);
      webScheduledTimers.set(item.id, timer);
    }
  }
}

export async function clearAllScheduledReminders(uid: string): Promise<void> {
  for (const timerId of webScheduledTimers.values()) {
    window.clearTimeout(timerId);
  }
  webScheduledTimers.clear();

  if (!uid || !isNativeAndroid()) return;
  const storageKey = `${REMINDER_IDS_STORAGE_PREFIX}${uid}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const ids: number[] = raw ? JSON.parse(raw) : [];
    if (Array.isArray(ids) && ids.length > 0) {
      await LocalNotifications.cancel({
        notifications: ids.filter((n) => typeof n === 'number').map((id) => ({ id })),
      });
    }
    window.localStorage.setItem(storageKey, JSON.stringify([]));
  } catch {
    // ignore cleanup failures
  }
}

export async function subscribeNativeNotificationTap(
  onTap: (payload: NotificationTapPayload) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};

  let handle: PluginListenerHandle | null = null;
  try {
    handle = await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const extra = action.notification?.extra as NotificationTapPayload | undefined;
      if (extra && extra.targetView) {
        onTap(extra);
      }
    });
  } catch {
    return () => {};
  }

  return () => {
    void handle?.remove();
  };
}
