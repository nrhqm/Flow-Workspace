import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import type { TaskStatus, WorkspaceTask } from '../types/workspace';
import type {
  NotificationEventSpec,
  ScheduledReminderSpec,
} from '../utils/notificationEngine';

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'flow_workspace_alerts';
const CHAT_REPLY_ACTION_TYPE_ID = 'FLOW_CHAT_REPLY';
const SEEN_STORAGE_PREFIX = 'flow_notif_seen_v1:';
const REMINDER_IDS_STORAGE_PREFIX = 'flow_notif_reminders_v1:';

export type NotificationTapPayload = Pick<
  NotificationEventSpec,
  'targetView' | 'taskId' | 'taskDate' | 'chatId' | 'kind'
>;

export type ForegroundBannerPayload = NotificationEventSpec;

export type NotificationPermissionSummary = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface NativePendingReply {
  chatId: string;
  text: string;
  createdAtMs?: number;
}

export interface NativePendingWidgetToggle {
  taskId: string;
  status: TaskStatus;
}

export interface NativeLaunchAction {
  action: 'new_schedule' | 'open_today' | 'open_task' | 'open_chat';
  taskId?: string;
  taskDate?: string;
  chatId?: string;
}

interface FlowNativeAndroidBridge {
  showChatNotificationWithReply?: (
    notifId: number,
    conversationTitle: string,
    senderName: string,
    messageText: string,
    chatId: string,
    isCommunity: boolean
  ) => boolean;
  updateDailyTasksWidget?: (payloadJson: string) => void;
  isPinWidgetSupported?: () => boolean;
  requestPinDailyTaskWidget?: () => boolean;
  consumePendingReplies?: () => string;
  consumePendingWidgetToggles?: () => string;
  consumeLaunchAction?: () => string;
}

declare global {
  interface Window {
    FlowNative?: FlowNativeAndroidBridge;
  }
}

const localMutationSuppress = new Map<string, number>();
const webScheduledTimers = new Map<number, number>();
let channelReady = false;
let actionTypesRegistered = false;

function getFlowNativeBridge(): FlowNativeAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  return window.FlowNative || null;
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Notifications are controlled directly via Android OS system notification settings.
 */
export function getNotificationsEnabledPref(): boolean {
  return true;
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
  if (!isNativeAndroid()) return;
  if (!channelReady) {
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
      // retry on next notification
    }
  }

  if (!actionTypesRegistered) {
    try {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: CHAT_REPLY_ACTION_TYPE_ID,
            actions: [
              {
                id: 'reply',
                title: 'Reply',
                input: true,
                inputPlaceholder: 'Reply message...',
                inputButtonTitle: 'Send',
              },
            ],
          },
        ],
      });
      actionTypesRegistered = true;
    } catch {
      // custom FlowNative RemoteInput handles direct reply primarily
    }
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
        const swOptions: NotificationOptions & {
          renotify?: boolean;
          vibrate?: number[];
          actions?: Array<{ action: string; title: string }>;
        } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/favicon-32x32.png',
          tag,
          renotify: true,
          vibrate: [180, 90, 180],
          data: extra,
          ...(extra.kind === 'incoming_message' && extra.chatId
            ? { actions: [{ action: 'reply', title: 'Reply' }] }
            : {}),
        };
        await reg.showNotification(title, swOptions);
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
  if (!uid) return false;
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
        const nativeBridge = getFlowNativeBridge();
        let postedViaMessagingStyle = false;

        // Use native Android MessagingStyle + RemoteInput inline Direct Reply for incoming chat messages
        if (
          spec.kind === 'incoming_message' &&
          spec.chatId &&
          typeof nativeBridge?.showChatNotificationWithReply === 'function'
        ) {
          postedViaMessagingStyle = Boolean(
            nativeBridge.showChatNotificationWithReply(
              spec.id,
              spec.title,
              spec.senderName || spec.title,
              spec.rawMessageText || spec.body,
              spec.chatId,
              Boolean(spec.isCommunity)
            )
          );
        }

        if (!postedViaMessagingStyle) {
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
                ...(spec.kind === 'incoming_message' && spec.chatId
                  ? { actionTypeId: CHAT_REPLY_ACTION_TYPE_ID }
                  : {}),
                extra,
              },
            ],
          });
        }
      }
    } catch {
      // fall through cleanly to foreground banner
    }
  } else {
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

      if (reminders.length === 0) {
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
  onTap: (payload: NotificationTapPayload) => void,
  onInlineReply?: (chatId: string, replyText: string) => void
): Promise<() => void> {
  const cleanups: Array<() => void> = [];

  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    const onSwMsg = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'FLOW_SW_NOTIFICATION_TAP' && data.payload?.targetView) {
        onTap(data.payload as NotificationTapPayload);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMsg);
    cleanups.push(() => navigator.serviceWorker.removeEventListener('message', onSwMsg));
  }

  if (isNativeAndroid()) {
    let handle: PluginListenerHandle | null = null;
    try {
      handle = await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const extra = action.notification?.extra as NotificationTapPayload | undefined;
        const typedReply = typeof action.inputValue === 'string' ? action.inputValue.trim() : '';
        if (action.actionId === 'reply' && typedReply && extra?.chatId && onInlineReply) {
          onInlineReply(extra.chatId, typedReply);
          return;
        }
        if (extra && extra.targetView) {
          onTap(extra);
        }
      });
      cleanups.push(() => {
        void handle?.remove();
      });
    } catch {
      // ignore if listener unavailable
    }
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export interface RemotePushAlertPayload {
  recipientUids: string[];
  title: string;
  body: string;
  kind?: string;
  targetView?: string;
  taskId?: string;
  taskDate?: string;
  chatId?: string;
}

export async function registerNativeFcmPush(
  onToken: (token: string) => void,
  onTap: (payload: NotificationTapPayload) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  const handles: PluginListenerHandle[] = [];

  try {
    await ensureAndroidNotificationChannel();
    const perm = await PushNotifications.checkPermissions();
    let receiveState = perm.receive;
    if (receiveState !== 'granted') {
      const req = await PushNotifications.requestPermissions();
      receiveState = req.receive;
    }
    if (receiveState !== 'granted') return () => {};

    handles.push(
      await PushNotifications.addListener('registration', (token) => {
        if (token?.value) onToken(token.value);
      })
    );
    handles.push(
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = (action.notification?.data || {}) as Partial<NotificationTapPayload>;
        if (data.targetView) {
          onTap({
            kind: data.kind || 'incoming_message',
            targetView: data.targetView,
            taskId: data.taskId,
            taskDate: data.taskDate,
            chatId: data.chatId,
          });
        }
      })
    );

    await PushNotifications.register();
  } catch {
    // Gracefully skip when google-services.json has not been added to the APK yet
  }

  return () => {
    for (const h of handles) {
      void h.remove();
    }
  };
}

export async function registerRemotePushToken(
  firebaseIdToken: string | undefined,
  fcmToken: string
): Promise<void> {
  const workerUrl = (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_PUSH_WORKER_URL || ''
  ).trim();
  if (!workerUrl || !firebaseIdToken || !fcmToken) return;

  try {
    await fetch(workerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify({
        action: 'register',
        token: fcmToken,
        platform: 'android',
      }),
    });
  } catch {
    // Non-blocking best-effort token registration
  }
}

export async function sendRemotePushAlert(
  firebaseIdToken: string | undefined,
  payload: RemotePushAlertPayload
): Promise<void> {
  const workerUrl = (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_PUSH_WORKER_URL || ''
  ).trim();
  if (!workerUrl || !firebaseIdToken || payload.recipientUids.length === 0) return;

  try {
    await fetch(workerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking best-effort background push
  }
}

export function syncAndroidDailyTaskWidget(tasks: WorkspaceTask[], todayIso: string): void {
  const bridge = getFlowNativeBridge();
  if (!bridge?.updateDailyTasksWidget) return;

  try {
    const todayTasks = tasks
      .filter((t) => t.date === todayIso)
      .sort((a, b) => {
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (a.status !== 'done' && b.status === 'done') return -1;
        return a.startTime.localeCompare(b.startTime);
      })
      .slice(0, 30)
      .map((t) => ({
        id: t.id,
        title: t.title,
        division: t.division,
        date: t.date,
        startTime: t.startTime,
        endTime: t.endTime,
        status: t.status,
      }));

    const openCount = todayTasks.filter((t) => t.status !== 'done').length;
    const todayLabel = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date());

    bridge.updateDailyTasksWidget(
      JSON.stringify({
        todayLabel,
        openCount,
        tasks: todayTasks,
      })
    );
  } catch {
    // ignore widget serialization errors
  }
}

export function clearAndroidDailyTaskWidget(): void {
  const bridge = getFlowNativeBridge();
  if (!bridge?.updateDailyTasksWidget) return;
  try {
    bridge.updateDailyTasksWidget(
      JSON.stringify({
        todayLabel: 'Not signed in',
        openCount: 0,
        tasks: [],
      })
    );
  } catch {
    // ignore
  }
}

export function canPinAndroidHomeWidget(): boolean {
  const bridge = getFlowNativeBridge();
  if (!bridge?.isPinWidgetSupported) return false;
  try {
    return Boolean(bridge.isPinWidgetSupported());
  } catch {
    return false;
  }
}

export function requestPinAndroidHomeWidget(): boolean {
  const bridge = getFlowNativeBridge();
  if (!bridge?.requestPinDailyTaskWidget) return false;
  try {
    return Boolean(bridge.requestPinDailyTaskWidget());
  } catch {
    return false;
  }
}

export function consumeNativePendingReplies(): NativePendingReply[] {
  const bridge = getFlowNativeBridge();
  if (!bridge?.consumePendingReplies) return [];
  try {
    const raw = bridge.consumePendingReplies();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is NativePendingReply =>
        Boolean(item) &&
        typeof item.chatId === 'string' &&
        item.chatId.length > 0 &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0
    );
  } catch {
    return [];
  }
}

export function consumeNativePendingWidgetToggles(): NativePendingWidgetToggle[] {
  const bridge = getFlowNativeBridge();
  if (!bridge?.consumePendingWidgetToggles) return [];
  try {
    const raw = bridge.consumePendingWidgetToggles();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is NativePendingWidgetToggle =>
        Boolean(item) &&
        typeof item.taskId === 'string' &&
        item.taskId.length > 0 &&
        (item.status === 'open' || item.status === 'done' || item.status === 'on_hold')
    );
  } catch {
    return [];
  }
}

export function consumeNativeLaunchAction(): NativeLaunchAction | null {
  const bridge = getFlowNativeBridge();
  if (!bridge?.consumeLaunchAction) return null;
  try {
    const raw = bridge.consumeLaunchAction();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NativeLaunchAction;
    if (!parsed || typeof parsed.action !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}
