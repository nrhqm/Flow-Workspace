/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import type {
  AppView,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  ContactRequest,
  DirectoryMember,
  MessageKind,
  PersonalContact,
  TaskAttachment,
  TaskNote,
  TaskStatus,
  UserProfile,
  WorkspaceTask,
} from './types/workspace';
import {
  applyAddCommunityMember,
  applyCommunityMemberAction,
  applyLeaveCommunity,
  canDeleteTask,
  canEditChatMessage,
  canManageCommunity,
  canViewDirectoryMember,
  computeExpiryIso,
  DEFAULT_DIVISIONS,
  getTodayIso,
  getUnreadCountForUser,
  isMemberOnline,
  isThreadVisibleToUser,
  makeContactRequestId,
  makeDirectChatId,
  makeId,
  popNavHistory,
  pruneExpiredMessages,
  pruneExpiredTasks,
  pruneExpiredThreads,
  pushNavHistory,
  toggleUserInList,
} from './utils/workspaceLogic';
import { ActionRateLimiter } from './utils/security';
import {
  buildUpcomingTaskReminders,
  classifyChatThreadNotification,
  classifyContactRequestNotification,
  classifyTaskNoteNotification,
  classifyTaskNotification,
} from './utils/notificationEngine';
import {
  clearAllScheduledReminders,
  clearAndroidDailyTaskWidget,
  consumeNativeLaunchAction,
  consumeNativePendingReplies,
  consumeNativePendingWidgetToggles,
  dispatchWorkspaceNotification,
  ensureAndroidNotificationChannel,
  getNotificationsEnabledPref,
  isLocalMutationSuppressed,
  isNativeAndroid,
  markLocalMutation,
  registerNativeFcmPush,
  registerRemotePushToken,
  requestAppNotificationPermission,
  sendRemotePushAlert,
  subscribeNativeNotificationTap,
  syncAndroidDailyTaskWidget,
  syncUpcomingTaskReminders,
  type ForegroundBannerPayload,
  type NotificationTapPayload,
} from './services/notifications';
import {
  checkForAppUpdate,
  triggerNativeApkUpdate,
  type ApkUpdateProgressDetail,
  type RemoteVersionInfo,
} from './services/appUpdater';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthOnboarding } from './components/AuthOnboarding';
import { NavigationChrome } from './components/NavigationChrome';
import { ScheduleView } from './components/ScheduleView';
import { ActivityView } from './components/ActivityView';
import { TodaysTaskView } from './components/TodaysTaskView';
import { MessagesView } from './components/MessagesView';
import { ProfileView } from './components/ProfileView';
import { TaskDetailModal } from './components/TaskDetailModal';
import { ModalPortal } from './components/ModalPortal';
import { Bell, X } from 'lucide-react';

const appRateLimiter = new ActionRateLimiter();

function toIsoString(val: unknown, fallback: string = new Date().toISOString()): string {
  if (typeof val === 'string' && val.length > 0) return val;
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

function sanitizeOptional<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const clean: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k as keyof T] = v as T[keyof T];
    }
  }
  return clean;
}

function FlowWorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const autoVerifySentForUidRef = useRef<Set<string>>(new Set());

  const [activeView, setActiveView] = useState<AppView>('schedule');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso());
  const [divisions, setDivisions] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem('flow_workspace_divisions_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((d) => typeof d === 'string')) {
          return parsed;
        }
      }
    } catch {
      // fallback to default divisions
    }
    return DEFAULT_DIVISIONS;
  });

  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [contacts, setContacts] = useState<PersonalContact[]>([]);
  const [connectedUids, setConnectedUids] = useState<string[]>([]);
  const [contactRequests, setContactRequests] = useState<ContactRequest[]>([]);
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [notesByTask, setNotesByTask] = useState<Record<string, TaskNote[]>>({});
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});

  const [selectedTaskDetailId, setSelectedTaskDetailId] = useState<string | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [pendingOpenChatId, setPendingOpenChatId] = useState<string | null>(null);
  const [pendingOpenNewSchedule, setPendingOpenNewSchedule] = useState(false);
  const [foregroundBanner, setForegroundBanner] = useState<ForegroundBannerPayload | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<RemoteVersionInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<ApkUpdateProgressDetail | null>(null);
  const inFlightOpsRef = useRef<Set<string>>(new Set());

  const directoryMapRef = useRef<Map<string, DirectoryMember>>(new Map());
  const tasksRef = useRef<WorkspaceTask[]>([]);
  const threadsRef = useRef<ChatThread[]>([]);
  const profileRef = useRef<UserProfile | null>(null);
  const activeViewRef = useRef<AppView>('schedule');
  const activeChatIdRef = useRef<string | null>(null);
  const foregroundBannerTimerRef = useRef<number | null>(null);
  const androidPermRequestedForUidRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    directoryMapRef.current = new Map(directory.map((m) => [m.uid, m]));
  }, [directory]);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  // Check for newer app version on startup & every 5 minutes (zero Firestore reads)
  useEffect(() => {
    let active = true;
    const runCheck = async () => {
      const info = await checkForAppUpdate();
      if (active && info) {
        setAvailableUpdate(info);
        setUpdateDismissed(false);
      }
    };
    void runCheck();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    }, 5 * 60_000);

    const onApkProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<ApkUpdateProgressDetail>).detail;
      if (detail) setUpdateProgress(detail);
    };
    window.addEventListener('flow:apk-update-progress', onApkProgress);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('flow:apk-update-progress', onApkProgress);
    };
  }, []);

  const showForegroundBanner = useCallback((payload: ForegroundBannerPayload) => {
    setForegroundBanner(payload);
    if (foregroundBannerTimerRef.current) {
      window.clearTimeout(foregroundBannerTimerRef.current);
    }
    foregroundBannerTimerRef.current = window.setTimeout(() => {
      setForegroundBanner(null);
      foregroundBannerTimerRef.current = null;
    }, 4500);
  }, []);

  const runWithOpLock = useCallback(
    async <T,>(opKey: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
      if (inFlightOpsRef.current.has(opKey)) return fallback;
      inFlightOpsRef.current.add(opKey);
      try {
        return await fn();
      } finally {
        inFlightOpsRef.current.delete(opKey);
      }
    },
    []
  );

  // Android / Browser Back-Button Navigation Stack
  const navHistoryRef = useRef<AppView[]>(['schedule']);
  const overlayBackHandlerRef = useRef<(() => boolean) | null>(null);
  const mobileNavOpenRef = useRef(false);
  const selectedTaskDetailIdRef = useRef<string | null>(null);

  useEffect(() => {
    mobileNavOpenRef.current = mobileNavOpen;
  }, [mobileNavOpen]);

  useEffect(() => {
    selectedTaskDetailIdRef.current = selectedTaskDetailId;
  }, [selectedTaskDetailId]);

  const registerOverlayBackHandler = useCallback((handler: (() => boolean) | null) => {
    overlayBackHandlerRef.current = handler;
  }, []);

  const navigateToView = useCallback((nextView: AppView) => {
    navHistoryRef.current = pushNavHistory(navHistoryRef.current, nextView);
    setActiveView(nextView);
    if (typeof window !== 'undefined' && window.history?.pushState) {
      window.history.pushState({ flowView: nextView }, '', window.location.href);
    }
  }, []);

  const handleNotificationNavigate = useCallback(
    (payload: NotificationTapPayload) => {
      setForegroundBanner(null);
      if (payload.taskDate) {
        setSelectedDate(payload.taskDate);
      }
      if (payload.chatId) {
        setPendingOpenChatId(payload.chatId);
        navigateToView('messages');
        return;
      }
      navigateToView(payload.targetView || 'schedule');
      if (payload.taskId) {
        setSelectedTaskDetailId(payload.taskId);
      }
    },
    [navigateToView]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !profile || needsOnboarding || needsEmailVerification) return;
    // Seed initial history sentinel so accidental Android back press never exits immediately
    if (!window.history.state?.flowRoot) {
      window.history.replaceState({ flowRoot: true, flowView: 'schedule' }, '', window.location.href);
      window.history.pushState({ flowSentinel: true, flowView: 'schedule' }, '', window.location.href);
    }

    const handlePopState = () => {
      // 1. Close mobile drawer if open
      if (mobileNavOpenRef.current) {
        setMobileNavOpen(false);
        window.history.pushState({ flowSentinel: true }, '', window.location.href);
        return;
      }

      // 2. Close task detail modal if open
      if (selectedTaskDetailIdRef.current) {
        setSelectedTaskDetailId(null);
        window.history.pushState({ flowSentinel: true }, '', window.location.href);
        return;
      }

      // 3. Let the active view close any open wizard/sheet/drawer/chat room
      if (overlayBackHandlerRef.current && overlayBackHandlerRef.current()) {
        window.history.pushState({ flowSentinel: true }, '', window.location.href);
        return;
      }

      // 4. Navigate back to the previously visited app screen
      if (navHistoryRef.current.length > 1) {
        const { nextView, nextStack } = popNavHistory(navHistoryRef.current);
        navHistoryRef.current = nextStack;
        setActiveView(nextView);
        if (nextStack.length === 1) {
          window.history.pushState({ flowSentinel: true, flowView: nextView }, '', window.location.href);
        }
        return;
      }

      // 5. Already at root view: keep user safely inside the app
      window.history.pushState({ flowSentinel: true, flowView: 'schedule' }, '', window.location.href);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [profile, needsOnboarding, needsEmailVerification]);

  // Complete pending mobile / WebView Google OAuth redirect result on startup
  useEffect(() => {
    void getRedirectResult(auth).catch((error: unknown) => {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${currentHost}" is not yet authorized in Firebase Auth settings. Add "${currentHost}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code && code !== 'auth/no-current-user') {
        setAuthError('Google sign-in redirect did not complete. Please try again.');
      }
    });
  }, []);

  const loadUserProfile = useCallback(async (user: User) => {
    const userRef = doc(db, 'users', user.uid);
    let snap;
    try {
      snap = await getDoc(userRef);
    } catch (firstErr) {
      // Retry once after brief delay for mobile 4G OAuth handover resilience
      await new Promise((resolve) => window.setTimeout(resolve, 750));
      try {
        snap = await getDoc(userRef);
      } catch (retryErr) {
        setAuthError('Network connection was interrupted while loading your profile. Please tap Google Sign-In again.');
        handleFirestoreError(firstErr ?? retryErr, OperationType.GET, `users/${user.uid}`);
      }
    }

    if (snap.exists()) {
      const raw = snap.data() as UserProfile;
      const syncedEmail = user.email || raw.email;
      if (user.email && user.email !== raw.email) {
        void updateDoc(userRef, {
          email: user.email,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      const normalized: UserProfile = {
        ...raw,
        email: syncedEmail,
        createdAt: toIsoString(raw.createdAt),
        updatedAt: toIsoString(raw.updatedAt),
      };
      setProfile(normalized);
      setNeedsOnboarding(!normalized.onboardingCompleted);

      // Ensure this user is always published in the shared /directory collection
      // so other accounts on web and Android can discover and connect with them.
      if (normalized.onboardingCompleted) {
        void setDoc(
          doc(db, 'directory', user.uid),
          {
            uid: user.uid,
            name: (normalized.name || user.displayName || 'Workspace Member').slice(0, 80),
            division: (normalized.division || 'General').slice(0, 80),
            company: (normalized.company || '').slice(0, 100),
            jobTitle: (normalized.jobTitle || 'Workspace Member').slice(0, 80),
            photoUrl: (normalized.photoUrl || user.photoURL || '').slice(0, 200000),
            online: true,
            lastSeen: 'Online',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }
    } else {
      setProfile(null);
      setNeedsOnboarding(true);
    }
  }, []);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      try {
        if (user) {
          const isGoogleAccount = user.providerData.some((p) => p.providerId === 'google.com');
          if (!user.emailVerified && !isGoogleAccount) {
            setNeedsEmailVerification(true);
            setProfile(null);
            setNeedsOnboarding(false);
            if (!autoVerifySentForUidRef.current.has(user.uid)) {
              autoVerifySentForUidRef.current.add(user.uid);
              void sendEmailVerification(user).catch(() => {});
            }
          } else {
            setNeedsEmailVerification(false);
            await loadUserProfile(user);
          }
        } else {
          setProfile(null);
          setNeedsOnboarding(false);
          setNeedsEmailVerification(false);
          setTasks([]);
          setNotesByTask({});
          setThreads([]);
          setMessagesByChat({});
          setDirectory([]);
          setContacts([]);
          setContactRequests([]);
          setConnectedUids([]);
          clearAndroidDailyTaskWidget();
        }
      } catch {
        // Error state already surfaced via setAuthError / console without locking authReady
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [loadUserProfile]);

  // Ensure the signed-in user's own division is selectable in schedule planning
  useEffect(() => {
    const userDiv = profile?.division?.trim();
    if (!userDiv) return;
    setDivisions((prev) => {
      if (prev.includes(userDiv)) return prev;
      const next = [userDiv, ...prev];
      try {
        window.localStorage.setItem('flow_workspace_divisions_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [profile?.division]);

  // Subscribe to Firestore collections when signed in and onboarding complete
  const activeUid = firebaseUser?.uid || null;

  // Keep Android Home Screen "Daily Tasks" Widget synchronized in real time
  useEffect(() => {
    if (!authReady || !activeUid || !profile || needsOnboarding || needsEmailVerification) return;
    syncAndroidDailyTaskWidget(tasks, getTodayIso());
  }, [authReady, activeUid, profile, needsOnboarding, needsEmailVerification, tasks]);

  // Send direct inline reply from Android Notification Panel (RemoteInput) straight to Firestore
  const sendInlineNotificationReply = useCallback(
    async (chatId: string, rawReplyText: string) => {
      const currentProfile = profileRef.current;
      const currentUser = auth.currentUser;
      const trimmed = rawReplyText.trim().slice(0, 1500);
      if (!currentProfile || !currentUser || !chatId || !trimmed) return;

      const msgId = makeId('msg');
      const nowIso = new Date().toISOString();
      const thread = threadsRef.current.find((t) => t.id === chatId);
      const otherUid = thread?.memberIds.find((id) => id !== currentProfile.uid);
      const otherMember = otherUid ? directoryMapRef.current.get(otherUid) : undefined;
      const initialStatus = otherMember && !isMemberOnline(otherMember) ? 'sent' : 'delivered';
      const nextUnreadCount =
        thread?.lastMessageSenderId === currentProfile.uid ? (thread?.unreadCount ?? 0) + 1 : 1;

      const newMsg: ChatMessage = {
        id: msgId,
        chatId,
        senderId: currentProfile.uid,
        senderName: currentProfile.name,
        text: trimmed,
        kind: 'text',
        status: initialStatus,
        readBy: [currentProfile.uid],
        createdAt: nowIso,
        expiresAt: computeExpiryIso(),
      };

      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: pruneExpiredMessages([...(prev[chatId] || []), newMsg]),
      }));

      setThreads((prev) =>
        prev.map((t) =>
          t.id === chatId
            ? {
                ...t,
                lastMessageText: trimmed,
                lastMessageSenderId: currentProfile.uid,
                lastMessageStatus: initialStatus,
                lastMessageAt: nowIso,
                updatedAt: nowIso,
              }
            : t
        )
      );

      markLocalMutation(`chat:${chatId}`);
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'chats', chatId, 'messages', msgId), {
          ...newMsg,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'chats', chatId), {
          lastMessageText: trimmed.slice(0, 290),
          lastMessageSenderId: currentProfile.uid,
          lastMessageStatus: initialStatus,
          lastMessageAt: nowIso,
          unreadCount: (thread?.unreadCount ?? 0) + 1,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}/messages/${msgId}`);
      }
    },
    []
  );

  // Initialize native Android notification channel, runtime permission, direct-reply & widget bridge
  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || needsEmailVerification) return;

    const drainNativeQueues = () => {
      // 1. Drain inline notification replies typed inside Android Notification Shade
      const pendingReplies = consumeNativePendingReplies();
      for (const reply of pendingReplies) {
        void sendInlineNotificationReply(reply.chatId, reply.text);
      }

      // 2. Drain task status toggles tapped directly on Android Home Screen Daily Tasks Widget
      const pendingToggles = consumeNativePendingWidgetToggles();
      for (const item of pendingToggles) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === item.taskId ? { ...t, status: item.status, updatedAt: new Date().toISOString() } : t
          )
        );
        markLocalMutation(`task:${item.taskId}`);
        void updateDoc(doc(db, 'tasks', item.taskId), {
          status: item.status,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      // 3. Handle Home Screen Widget (+ Schedule / task tap) & launcher shortcut intents
      const launch = consumeNativeLaunchAction();
      if (launch) {
        if (launch.action === 'new_schedule') {
          setSelectedDate(getTodayIso());
          navigateToView('schedule');
          setPendingOpenNewSchedule(true);
        } else if (launch.action === 'open_today') {
          navigateToView('today');
        } else if (launch.action === 'open_task') {
          if (launch.taskDate) setSelectedDate(launch.taskDate);
          navigateToView('today');
          if (launch.taskId) setSelectedTaskDetailId(launch.taskId);
        } else if (launch.action === 'open_chat' && launch.chatId) {
          setPendingOpenChatId(launch.chatId);
          navigateToView('messages');
        }
      }
    };

    // Handle PWA shortcut / Service Worker query params (/?action=new_schedule, /?view=today, etc.)
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const actionParam = params.get('action');
      const viewParam = params.get('view') as AppView | null;
      const taskIdParam = params.get('taskId');
      const taskDateParam = params.get('taskDate');
      const chatIdParam = params.get('chatId');

      if (actionParam || viewParam || taskIdParam || chatIdParam) {
        if (actionParam === 'new_schedule') {
          setSelectedDate(getTodayIso());
          navigateToView('schedule');
          setPendingOpenNewSchedule(true);
        } else if (chatIdParam) {
          setPendingOpenChatId(chatIdParam);
          navigateToView('messages');
        } else if (
          viewParam &&
          ['schedule', 'activity', 'today', 'messages', 'profile'].includes(viewParam)
        ) {
          if (taskDateParam) setSelectedDate(taskDateParam);
          navigateToView(viewParam);
          if (taskIdParam) setSelectedTaskDetailId(taskIdParam);
        }

        params.delete('action');
        params.delete('view');
        params.delete('taskId');
        params.delete('taskDate');
        params.delete('chatId');
        params.delete('focusReply');
        const cleanQuery = params.toString();
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`
        );
      }
    }

    drainNativeQueues();
    const onNativeSync = () => drainNativeQueues();
    const onVisSync = () => {
      if (document.visibilityState === 'visible') drainNativeQueues();
    };
    window.addEventListener('flow:native-sync', onNativeSync);
    document.addEventListener('visibilitychange', onVisSync);

    let unsubTap: (() => void) | null = null;
    let unsubPush: (() => void) | null = null;
    void (async () => {
      if (isNativeAndroid()) {
        await ensureAndroidNotificationChannel();
        if (
          getNotificationsEnabledPref() &&
          !androidPermRequestedForUidRef.current.has(activeUid)
        ) {
          androidPermRequestedForUidRef.current.add(activeUid);
          await requestAppNotificationPermission();
        }
        unsubPush = await registerNativeFcmPush(
          (fcmToken) => {
            void auth.currentUser?.getIdToken().then((idToken) => {
              void registerRemotePushToken(idToken, fcmToken);
            });
          },
          handleNotificationNavigate
        );
      }
      unsubTap = await subscribeNativeNotificationTap(
        handleNotificationNavigate,
        (chatId, replyText) => {
          void sendInlineNotificationReply(chatId, replyText);
        }
      );
    })();

    return () => {
      window.removeEventListener('flow:native-sync', onNativeSync);
      document.removeEventListener('visibilitychange', onVisSync);
      unsubTap?.();
      unsubPush?.();
    };
  }, [
    authReady,
    activeUid,
    needsOnboarding,
    needsEmailVerification,
    handleNotificationNavigate,
    navigateToView,
    sendInlineNotificationReply,
  ]);

  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || needsEmailVerification) return;

    let tasksHydrated = false;
    const prevTasksMap = new Map<string, WorkspaceTask>();

    const tasksQuery = query(
      collection(db, 'tasks'),
      where('memberIds', 'array-contains', activeUid),
      limit(40)
    );
    const unsubTasks = onSnapshot(
      tasksQuery,
      (snap) => {
        const loaded: WorkspaceTask[] = [];
        const loadedById = new Map<string, WorkspaceTask>();
        snap.forEach((docSnap) => {
          const data = docSnap.data() as WorkspaceTask;
          const normalized: WorkspaceTask = {
            ...data,
            id: docSnap.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
          loaded.push(normalized);
          loadedById.set(normalized.id, normalized);
        });

        if (tasksHydrated) {
          for (const change of snap.docChanges()) {
            if (change.type !== 'added' && change.type !== 'modified') continue;
            const nextTask = loadedById.get(change.doc.id);
            if (!nextTask) continue;
            if (!isLocalMutationSuppressed(`task:${nextTask.id}`)) {
              const event = classifyTaskNotification(
                prevTasksMap.get(nextTask.id),
                nextTask,
                activeUid,
                directoryMapRef.current
              );
              if (event) {
                void dispatchWorkspaceNotification(activeUid, event, showForegroundBanner);
              }
            }
          }
        }
        tasksHydrated = true;
        prevTasksMap.clear();
        for (const [id, task] of loadedById.entries()) {
          prevTasksMap.set(id, task);
        }

        const pruned = pruneExpiredTasks(loaded);
        setTasks(pruned);
        const upcoming = buildUpcomingTaskReminders(pruned);
        void syncUpcomingTaskReminders(activeUid, upcoming, showForegroundBanner);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'tasks');
      }
    );

    let chatsHydrated = false;
    const prevChatsMap = new Map<string, ChatThread>();

    const chatsQuery = query(
      collection(db, 'chats'),
      where('memberIds', 'array-contains', activeUid),
      limit(30)
    );
    const unsubChats = onSnapshot(
      chatsQuery,
      (snap) => {
        const loaded: ChatThread[] = [];
        const loadedById = new Map<string, ChatThread>();
        snap.forEach((docSnap) => {
          const data = docSnap.data() as ChatThread;
          const normalized: ChatThread = {
            ...data,
            id: docSnap.id,
            unreadCount: data.unreadCount ?? 0,
            lastMessageAt: toIsoString(data.lastMessageAt, toIsoString(data.updatedAt)),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
          loaded.push(normalized);
          loadedById.set(normalized.id, normalized);
        });

        if (chatsHydrated) {
          const isReadingMessages =
            activeViewRef.current === 'messages' &&
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible';
          for (const change of snap.docChanges()) {
            if (change.type !== 'added' && change.type !== 'modified') continue;
            const nextThread = loadedById.get(change.doc.id);
            if (!nextThread) continue;
            if (
              !isLocalMutationSuppressed(`chat:${nextThread.id}`) &&
              isThreadVisibleToUser(nextThread, activeUid, directoryMapRef.current)
            ) {
              const event = classifyChatThreadNotification(
                prevChatsMap.get(nextThread.id),
                nextThread,
                activeUid,
                directoryMapRef.current,
                activeChatIdRef.current,
                isReadingMessages
              );
              if (event) {
                void dispatchWorkspaceNotification(activeUid, event, showForegroundBanner);
              }
            }
          }
        }
        chatsHydrated = true;
        prevChatsMap.clear();
        for (const [id, thread] of loadedById.entries()) {
          prevChatsMap.set(id, thread);
        }

        setThreads(pruneExpiredThreads(loaded));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'chats');
      }
    );

    const directoryQuery = query(collection(db, 'directory'), limit(200));
    const unsubDirectory = onSnapshot(
      directoryQuery,
      (snap) => {
        const list: DirectoryMember[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as DirectoryMember;
          list.push({
            ...data,
            uid: data.uid || docSnap.id,
            updatedAt: toIsoString(data.updatedAt),
          });
        });
        setDirectory(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'directory');
      }
    );

    let requestsHydrated = false;
    const prevRequestsMap = new Map<string, ContactRequest>();

    const requestsQuery = query(
      collection(db, 'contactRequests'),
      where('participantIds', 'array-contains', activeUid),
      limit(100)
    );
    const unsubRequests = onSnapshot(
      requestsQuery,
      (snap) => {
        const reqs: ContactRequest[] = [];
        const reqById = new Map<string, ContactRequest>();
        const acceptedPeerIds = new Set<string>();
        snap.forEach((docSnap) => {
          const data = docSnap.data() as ContactRequest;
          const normalized: ContactRequest = {
            ...data,
            id: docSnap.id,
            createdAt: toIsoString(data.createdAt),
          };
          reqs.push(normalized);
          reqById.set(normalized.id, normalized);
          if (normalized.status === 'accepted') {
            const peer = normalized.fromUid === activeUid ? normalized.toUid : normalized.fromUid;
            if (peer) acceptedPeerIds.add(peer);
          }
        });

        if (requestsHydrated) {
          for (const change of snap.docChanges()) {
            if (change.type !== 'added' && change.type !== 'modified') continue;
            const nextReq = reqById.get(change.doc.id);
            if (!nextReq) continue;
            const peerUid = nextReq.fromUid === activeUid ? nextReq.toUid : nextReq.fromUid;
            const peerMember = directoryMapRef.current.get(peerUid);
            const peerVisible = !peerMember || canViewDirectoryMember(peerMember, activeUid);
            if (!isLocalMutationSuppressed(`req:${nextReq.id}`) && peerVisible) {
              const event = classifyContactRequestNotification(
                prevRequestsMap.get(nextReq.id),
                nextReq,
                activeUid,
                directoryMapRef.current
              );
              if (event) {
                void dispatchWorkspaceNotification(activeUid, event, showForegroundBanner);
              }
            }
          }
        }
        requestsHydrated = true;
        prevRequestsMap.clear();
        for (const [id, req] of reqById.entries()) {
          prevRequestsMap.set(id, req);
        }

        setContactRequests(reqs);
        setConnectedUids(Array.from(acceptedPeerIds));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'contactRequests');
      }
    );

    const contactsQuery = query(collection(db, 'users', activeUid, 'contacts'), limit(100));
    const unsubContacts = onSnapshot(
      contactsQuery,
      (snap) => {
        const list: PersonalContact[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as PersonalContact;
          list.push({
            ...data,
            id: docSnap.id,
            createdAt: toIsoString(data.createdAt),
          });
        });
        setContacts(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `users/${activeUid}/contacts`);
      }
    );

    return () => {
      unsubTasks();
      unsubChats();
      unsubDirectory();
      unsubRequests();
      unsubContacts();
    };
  }, [authReady, activeUid, needsOnboarding, needsEmailVerification, showForegroundBanner]);

  // Presence is only triggered while the user is inside the Messages tab to conserve Spark quota
  useEffect(() => {
    if (!authReady || !activeUid || !profile || needsOnboarding || needsEmailVerification) return;

    const markPresence = (online: boolean) => {
      const nowLabel = online ? 'Online' : new Date().toISOString();
      void setDoc(
        doc(db, 'directory', activeUid),
        {
          uid: activeUid,
          name: (profile.name || 'Workspace Member').slice(0, 80),
          division: (profile.division || 'General').slice(0, 80),
          company: (profile.company || '').slice(0, 100),
          jobTitle: (profile.jobTitle || 'Workspace Member').slice(0, 80),
          photoUrl: (profile.photoUrl || '').slice(0, 200000),
          visibility: profile.visibility === 'private' ? 'private' : 'public',
          allowedViewerIds: profile.visibility === 'private' ? profile.allowedViewerIds || [] : [],
          online,
          lastSeen: nowLabel,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    };

    if (activeView !== 'messages') {
      markPresence(false);
      return;
    }

    markPresence(document.visibilityState === 'visible');
    const heartbeatId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        markPresence(true);
      }
    }, 180_000);
    const onVisibility = () => {
      markPresence(document.visibilityState === 'visible');
    };
    const onPageHide = () => markPresence(false);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    return () => {
      window.clearInterval(heartbeatId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
    };
  }, [authReady, activeUid, profile, activeView, needsOnboarding, needsEmailVerification]);

  // Real-time messages subcollection listener for currently open chat room
  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || needsEmailVerification || !activeChatId) return;

    const msgsQuery = query(collection(db, 'chats', activeChatId, 'messages'), limit(60));
    const unsub = onSnapshot(
      msgsQuery,
      (snap) => {
        const list: ChatMessage[] = [];
        const toMarkRead: ChatMessage[] = [];
        snap.forEach((docSnap) => {
          const raw = docSnap.data() as ChatMessage;
          const msg: ChatMessage = {
            ...raw,
            id: docSnap.id,
            createdAt: toIsoString(raw.createdAt),
            ...(raw.editedAt ? { editedAt: toIsoString(raw.editedAt) } : {}),
          };
          list.push(msg);
          if (msg.senderId !== activeUid && !msg.readBy?.includes(activeUid)) {
            toMarkRead.push(msg);
          }
        });
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setMessagesByChat((prev) => ({
          ...prev,
          [activeChatId]: pruneExpiredMessages(list),
        }));

        if (toMarkRead.length > 0) {
          const batch = writeBatch(db);
          for (const unreadMsg of toMarkRead.slice(0, 8)) {
            batch.update(doc(db, 'chats', activeChatId, 'messages', unreadMsg.id), {
              status: 'read',
              readBy: arrayUnion(activeUid),
            });
          }
          batch.update(doc(db, 'chats', activeChatId), {
            unreadCount: 0,
            updatedAt: serverTimestamp(),
          });
          setThreads((prev) =>
            prev.map((t) => (t.id === activeChatId ? { ...t, unreadCount: 0 } : t))
          );
          void batch.commit().catch(() => {});
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/messages`);
      }
    );

    return unsub;
  }, [authReady, activeUid, needsOnboarding, needsEmailVerification, activeChatId]);

  // Real-time task notes listener only while TaskDetailModal is open (conserves Firestore reads)
  const syncedNoteTaskIds = useMemo(
    () => (selectedTaskDetailId ? [selectedTaskDetailId] : []),
    [selectedTaskDetailId]
  );

  useEffect(() => {
    if (
      !authReady ||
      !activeUid ||
      needsOnboarding ||
      needsEmailVerification ||
      syncedNoteTaskIds.length === 0
    ) {
      return;
    }
    const unsubs: Unsubscribe[] = syncedNoteTaskIds.map((taskId) => {
      let hydrated = false;
      const seenIds = new Set<string>();
      const notesQuery = query(collection(db, 'tasks', taskId, 'notes'), limit(100));
      return onSnapshot(
        notesQuery,
        (snap) => {
          const loaded: TaskNote[] = [];
          const loadedById = new Map<string, TaskNote>();
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as TaskNote;
            const normalized: TaskNote = {
              ...raw,
              id: docSnap.id,
              createdAt: toIsoString(raw.createdAt),
            };
            loaded.push(normalized);
            loadedById.set(normalized.id, normalized);
          });

          if (hydrated) {
            for (const change of snap.docChanges()) {
              if (change.type !== 'added') continue;
              const note = loadedById.get(change.doc.id);
              if (!note || seenIds.has(note.id)) continue;
              if (!isLocalMutationSuppressed(`note:${note.id}`)) {
                const parentTask = tasksRef.current.find((t) => t.id === taskId);
                const event = classifyTaskNoteNotification(parentTask, note, activeUid);
                if (event) {
                  void dispatchWorkspaceNotification(activeUid, event, showForegroundBanner);
                }
              }
            }
          }
          hydrated = true;
          seenIds.clear();
          for (const n of loaded) seenIds.add(n.id);

          loaded.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          setNotesByTask((prev) => ({
            ...prev,
            [taskId]: loaded,
          }));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `tasks/${taskId}/notes`);
        }
      );
    });
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, activeUid, needsOnboarding, needsEmailVerification, syncedNoteTaskIds, showForegroundBanner]);

  const handleGoogleLogin = async () => {
    const limitCheck = appRateLimiter.checkAndRecord('auth_google', 6, 60_000);
    if (!limitCheck.allowed) {
      setAuthError('Too many sign-in attempts. Please wait a moment and try again.');
      return;
    }

    setAuthError(null);
    setAuthLoading(true);
    try {
      // 1. Native Android Google Account Picker (shows accounts already signed into the phone)
      const nativeBridge = (window as unknown as {
        FlowNative?: { startGoogleSignIn?: () => boolean };
      }).FlowNative;
      if (Capacitor.isNativePlatform() && typeof nativeBridge?.startGoogleSignIn === 'function') {
        const nativeResult = await new Promise<{
          idToken?: string;
          code?: number;
          error?: string;
        }>((resolve) => {
          let settled = false;
          const onEvent = (ev: Event) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('flow:native-google-auth', onEvent);
            window.clearTimeout(timeoutId);
            const detail = (ev as CustomEvent<{ idToken?: string; code?: number; error?: string }>)
              .detail;
            resolve(detail || { error: 'Google Sign-In failed' });
          };
          const timeoutId = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            window.removeEventListener('flow:native-google-auth', onEvent);
            resolve({ code: -2, error: 'Timed out waiting for Google account picker' });
          }, 60_000);

          window.addEventListener('flow:native-google-auth', onEvent);
          const launched = nativeBridge.startGoogleSignIn?.();
          if (!launched) {
            settled = true;
            window.removeEventListener('flow:native-google-auth', onEvent);
            window.clearTimeout(timeoutId);
            resolve({ code: 10, error: 'Native Google Sign-In unavailable' });
          }
        });

        if (nativeResult.idToken) {
          const credential = GoogleAuthProvider.credential(nativeResult.idToken);
          await signInWithCredential(auth, credential);
          return;
        }
        // 12501 = user cancelled the native account picker
        if (nativeResult.code === 12501) {
          setAuthError('Google sign-in was cancelled.');
          return;
        }
        // If code 10 (SHA-1 not yet registered in Firebase Console), fall through to WebView OAuth popup
        if (nativeResult.code && nativeResult.code !== 10) {
          setAuthError(`Native Google Sign-In error (${nativeResult.code}): ${nativeResult.error || 'Try again.'}`);
          return;
        }
      }

      // 2. Web & Fallback OAuth popup
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (
        !Capacitor.isNativePlatform() &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          // fall through to user notice
        }
      }
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      setAuthError(
        code === 'auth/popup-closed-by-user'
          ? 'Google sign-in window was closed before completing. Please try again.'
          : code === 'auth/unauthorized-domain'
            ? `Domain "${currentHost}" is not yet authorized in Firebase Auth settings. Add "${currentHost}" in Firebase Console → Authentication → Settings → Authorized domains.`
            : code === 'auth/network-request-failed'
              ? 'Network connection failed during Google sign-in. Check your internet connection and try again.'
              : 'Google sign-in could not complete right now. Please check your connection and try again.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailLogin = async (email: string, password: string, botTrap = '') => {
    if (botTrap.trim()) {
      return;
    }
    const limitCheck = appRateLimiter.checkAndRecord('auth_login', 8, 60_000);
    if (!limitCheck.allowed) {
      setAuthError('Too many login attempts. Please wait a minute before trying again.');
      return;
    }

    setAuthError(null);
    if (!email || !password) {
      setAuthError('Please enter your email and password, or tap the Google button to sign in.');
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        if (password.length < 6) {
          setAuthError('Password must be at least 6 characters.');
          return;
        }
        try {
          await createUserWithEmailAndPassword(auth, email, password);
          return;
        } catch (createErr) {
          const createCode = (createErr as { code?: string })?.code || '';
          if (createCode === 'auth/email-already-in-use') {
            setAuthError(
              'Wrong password, or this email uses Google Sign-In. Tap the Google (G) button or "i forgot" to set/reset your password.'
            );
          } else if (createCode === 'auth/weak-password') {
            setAuthError('Password must be at least 6 characters.');
          } else if (createCode === 'auth/invalid-email') {
            setAuthError('Please enter a valid email address.');
          } else if (createCode === 'auth/operation-not-allowed') {
            setAuthError(
              'Email/Password login is not enabled in Firebase Authentication yet. Tap the Google button to sign in.'
            );
          } else {
            setAuthError(
              'Wrong email/password, or this email uses Google Sign-In. Tap the Google (G) button to sign in.'
            );
          }
          return;
        }
      }
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setAuthError(
          'Email/Password login is not enabled in Firebase Authentication yet. Tap the Google button to sign in.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${currentHost}" is not authorized yet in Firebase Auth settings. Add "${currentHost}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/invalid-email') {
        setAuthError('Please enter a valid email address.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Too many failed attempts. Please wait a moment or sign in with Google.');
      } else {
        setAuthError(
          'Wrong email/password, or this email uses Google Sign-In. Tap the Google (G) button to sign in.'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleForgotPassword = async (email: string): Promise<string> => {
    if (!email) return 'Please enter your email address first.';
    const limitCheck = appRateLimiter.checkAndRecord('auth_forgot', 4, 120_000);
    if (!limitCheck.allowed) {
      return 'Too many password reset requests. Please wait a moment.';
    }
    try {
      await sendPasswordResetEmail(auth, email);
      return `If an Email/Password account exists for ${email}, recovery instructions have been sent (check Spam too). Google accounts sign in directly with Google.`;
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        return 'Email/Password login is not enabled yet in Firebase Console. Sign in with the Google button instead.';
      }
      if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        return `Domain "${currentHost}" is not yet listed under Firebase Authorized Domains.`;
      }
      if (code === 'auth/invalid-email') {
        return 'Please enter a valid email address.';
      }
      return `If an Email/Password account exists for ${email}, a recovery link will be sent shortly.`;
    }
  };

  const handleResendVerification = async (): Promise<string> => {
    if (!firebaseUser) return 'No active session.';
    const limitCheck = appRateLimiter.checkAndRecord('auth_verify', 3, 60_000);
    if (!limitCheck.allowed) {
      return 'Please wait a minute before requesting another verification link.';
    }
    try {
      await sendEmailVerification(firebaseUser);
      return `Verification link sent to ${firebaseUser.email || 'your email'}. Check your inbox and Spam folder.`;
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/too-many-requests') {
        return 'Too many verification requests. Please wait a few minutes and check your inbox or Spam folder.';
      }
      return 'Could not send verification link right now. Please try again shortly.';
    }
  };

  const handleRefreshVerification = async () => {
    if (!firebaseUser) return;
    setAuthError(null);
    setAuthLoading(true);
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      const current = auth.currentUser;
      if (current?.emailVerified) {
        setFirebaseUser(current);
        setNeedsEmailVerification(false);
        await loadUserProfile(current);
      } else {
        setAuthError(
          'Email is not verified yet. Open the link in your inbox or Spam folder first, then tap Continue.'
        );
      }
    } catch {
      setAuthError('Could not check verification status right now. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUpdateCredentials = async (payload: {
    newEmail?: string;
    newPassword?: string;
  }): Promise<{ ok: boolean; message: string }> => {
    if (!firebaseUser) {
      return { ok: false, message: 'No active user session.' };
    }

    const applyUpdate = async () => {
      if (payload.newPassword) {
        await updatePassword(firebaseUser, payload.newPassword);
      }
      if (payload.newEmail && payload.newEmail !== firebaseUser.email) {
        await verifyBeforeUpdateEmail(firebaseUser, payload.newEmail);
      }
    };

    try {
      await applyUpdate();
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') {
        const hasGoogle = firebaseUser.providerData.some((p) => p.providerId === 'google.com');
        if (hasGoogle) {
          try {
            await reauthenticateWithPopup(firebaseUser, googleProvider);
            await applyUpdate();
          } catch {
            return {
              ok: false,
              message: 'Please confirm your Google sign-in or log out and back in before updating credentials.',
            };
          }
        } else {
          return {
            ok: false,
            message: 'For security, please log out and log back in before updating your email or password.',
          };
        }
      } else if (code === 'auth/email-already-in-use') {
        return { ok: false, message: 'That email address is already registered to another account.' };
      } else if (code === 'auth/invalid-email') {
        return { ok: false, message: 'Please enter a valid email address.' };
      } else if (code === 'auth/weak-password') {
        return { ok: false, message: 'Password must be at least 6 characters.' };
      } else if (code === 'auth/too-many-requests') {
        return { ok: false, message: 'Too many requests. Please wait a few minutes before retrying.' };
      } else if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          message: 'Email verification update is not enabled yet in Firebase Console.',
        };
      } else {
        return {
          ok: false,
          message: 'Could not update credentials right now. Please try again.',
        };
      }
    }

    if (payload.newPassword && payload.newEmail) {
      return {
        ok: true,
        message: `Password saved and verification link sent to ${payload.newEmail}. Click the link in your inbox to finish changing your email.`,
      };
    }
    if (payload.newEmail) {
      return {
        ok: true,
        message: `Verification link sent to ${payload.newEmail}. Click the link in your inbox (or Spam) to confirm your new email.`,
      };
    }
    return {
      ok: true,
      message: 'Password saved. You can now sign in with your email and password as well as Google.',
    };
  };

  const handleSendResetEmail = async (): Promise<{ ok: boolean; message: string }> => {
    const targetEmail = firebaseUser?.email || profile?.email || '';
    if (!targetEmail) {
      return { ok: false, message: 'No email address is attached to this account.' };
    }
    const msg = await handleForgotPassword(targetEmail);
    const failed =
      msg.includes('not enabled') ||
      msg.includes('Authorized Domains') ||
      msg.includes('valid email') ||
      msg.includes('Too many');
    return { ok: !failed, message: msg };
  };

  const handleCompleteOnboarding = async (data: {
    name: string;
    division: string;
    company: string;
    phone: string;
  }) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const nowIso = new Date().toISOString();
    const newProfile: UserProfile = {
      uid,
      name: data.name.slice(0, 80),
      division: data.division.slice(0, 80),
      company: data.company.slice(0, 100),
      phone: data.phone.slice(0, 24),
      email: (firebaseUser.email || '').slice(0, 160),
      jobTitle: 'Workspace Member',
      photoUrl: (firebaseUser.photoURL || '').slice(0, 200000),
      visibility: 'public',
      allowedViewerIds: [],
      onboardingCompleted: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid), {
        ...newProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'directory', uid), {
        uid,
        name: newProfile.name,
        division: newProfile.division,
        company: newProfile.company,
        jobTitle: newProfile.jobTitle,
        photoUrl: newProfile.photoUrl,
        visibility: 'public',
        allowedViewerIds: [],
        online: true,
        lastSeen: 'Online',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }

    setProfile(newProfile);
    setNeedsOnboarding(false);
    navHistoryRef.current = ['schedule'];
    setActiveView('schedule');
  };

  const handleUpdateProfile = async (patch: Partial<UserProfile>) => {
    if (!profile || !firebaseUser) return;
    const updated: UserProfile = {
      ...profile,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    setProfile(updated);
    setDirectory((prev) =>
      prev.map((m) =>
        m.uid === updated.uid
          ? {
              ...m,
              name: updated.name,
              division: updated.division,
              company: updated.company,
              photoUrl: updated.photoUrl,
              visibility: updated.visibility ?? m.visibility ?? 'public',
              allowedViewerIds: updated.allowedViewerIds ?? m.allowedViewerIds ?? [],
              phone: updated.phone,
              email: updated.email,
            }
          : m
      )
    );

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', updated.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'directory', updated.uid), {
        name: updated.name,
        division: updated.division,
        company: updated.company,
        photoUrl: updated.photoUrl,
        visibility: updated.visibility === 'private' ? 'private' : 'public',
        allowedViewerIds: updated.visibility === 'private' ? updated.allowedViewerIds || [] : [],
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${updated.uid}`);
    }
  };

  const handleLogout = async () => {
    clearAndroidDailyTaskWidget();
    if (firebaseUser) {
      await clearAllScheduledReminders(firebaseUser.uid);
      void updateDoc(doc(db, 'directory', firebaseUser.uid), {
        online: false,
        lastSeen: 'Offline',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await signOut(auth);
    }
    setProfile(null);
    setNeedsOnboarding(false);
    setNeedsEmailVerification(false);
    setAuthError(null);
    setForegroundBanner(null);
    setPendingOpenChatId(null);
    setSelectedTaskDetailId(null);
    setActiveChatId(null);
    setTasks([]);
    setNotesByTask({});
    setThreads([]);
    setMessagesByChat({});
    setDirectory([]);
    setContacts([]);
    setContactRequests([]);
    setConnectedUids([]);
    navHistoryRef.current = ['schedule'];
    setActiveView('schedule');
  };

  const handleDeleteAccount = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) {
      return { ok: false, error: 'No active session found.' };
    }
    const uid = firebaseUser.uid;
    try {
      clearAndroidDailyTaskWidget();
      await clearAllScheduledReminders(uid);

      const batch = writeBatch(db);
      batch.delete(doc(db, 'directory', uid));
      batch.delete(doc(db, 'users', uid));
      await batch.commit().catch(() => {});
      await deleteDoc(doc(db, 'userFcmTokens', uid)).catch(() => {});

      try {
        await deleteUser(firebaseUser);
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/requires-recent-login') {
          await reauthenticateWithPopup(firebaseUser, googleProvider);
          await deleteUser(firebaseUser);
        } else {
          throw err;
        }
      }

      setProfile(null);
      setNeedsOnboarding(false);
      setNeedsEmailVerification(false);
      setAuthError(null);
      setForegroundBanner(null);
      setPendingOpenChatId(null);
      setSelectedTaskDetailId(null);
      setActiveChatId(null);
      setTasks([]);
      setNotesByTask({});
      setThreads([]);
      setMessagesByChat({});
      setDirectory([]);
      setContacts([]);
      setContactRequests([]);
      setConnectedUids([]);
      navHistoryRef.current = ['schedule'];
      setActiveView('schedule');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete account.';
      return { ok: false, error: msg };
    }
  };

  const handleCreateTask = async (taskData: {
    title: string;
    category: string;
    description: string;
    division: string;
    date: string;
    startTime: string;
    endTime: string;
    deadline: string;
    memberIds: string[];
    attachments: TaskAttachment[];
  }) => {
    if (!profile) return;
    const limitCheck = appRateLimiter.checkAndRecord(`task:${profile.uid}`, 15, 60_000);
    if (!limitCheck.allowed) return;

    const id = makeId('task');
    await runWithOpLock(
      `create_task:${taskData.title}:${taskData.date}:${taskData.startTime}`,
      async () => {
        const nowIso = new Date().toISOString();
        const expiresAt = computeExpiryIso();

        const newTask: WorkspaceTask = {
          id,
          title: taskData.title,
          category: taskData.category,
          description: taskData.description,
          division: taskData.division,
          date: taskData.date,
          startTime: taskData.startTime,
          endTime: taskData.endTime,
          deadline: taskData.deadline,
          location: `${taskData.division} Division`,
          status: 'open',
          creatorId: profile.uid,
          memberIds: Array.from(new Set([profile.uid, ...taskData.memberIds])),
          attachments: taskData.attachments,
          createdAt: nowIso,
          updatedAt: nowIso,
          expiresAt,
        };

        setTasks((prev) => [newTask, ...prev]);
        markLocalMutation(`task:${id}`);

        if (firebaseUser) {
          try {
            await setDoc(doc(db, 'tasks', id), {
              ...newTask,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            const recipients = newTask.memberIds.filter((m) => m !== profile.uid);
            if (recipients.length > 0) {
              void firebaseUser.getIdToken().then((idTok) =>
                sendRemotePushAlert(idTok, {
                  recipientUids: recipients,
                  title: `New Schedule · ${newTask.division}`,
                  body: `${profile.name} scheduled "${newTask.title}" (${newTask.date} ${newTask.startTime})`,
                  kind: 'new_schedule',
                  targetView: 'schedule',
                  taskId: id,
                  taskDate: newTask.date,
                })
              );
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `tasks/${id}`);
          }
        }
      },
      undefined
    );
  };

  const handleUpdateTaskStatus = async (taskId: string, status: TaskStatus) => {
    await runWithOpLock(
      `task_status:${taskId}`,
      async () => {
        const nowIso = new Date().toISOString();
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status, updatedAt: nowIso } : t))
        );
        markLocalMutation(`task:${taskId}`);

        if (firebaseUser) {
          try {
            await updateDoc(doc(db, 'tasks', taskId), {
              status,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
          }
        }
      },
      undefined
    );
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!profile) return;
    const target = tasks.find((t) => t.id === taskId);
    if (!target || !canDeleteTask(target, profile.uid)) return;

    await runWithOpLock(
      `task_del:${taskId}`,
      async () => {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
        if (selectedTaskDetailId === taskId) setSelectedTaskDetailId(null);

        if (firebaseUser) {
          try {
            await deleteDoc(doc(db, 'tasks', taskId));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `tasks/${taskId}`);
          }
        }
      },
      undefined
    );
  };

  const handleShareTaskMembers = async (taskId: string, nextMemberIds: string[]) => {
    if (!profile) return;
    const target = tasks.find((t) => t.id === taskId);
    if (!target || target.creatorId !== profile.uid) return;

    const mergedMembers = Array.from(
      new Set([target.creatorId, profile.uid, ...nextMemberIds])
    ).slice(0, 20);

    await runWithOpLock(
      `task_share:${taskId}`,
      async () => {
        const nowIso = new Date().toISOString();
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, memberIds: mergedMembers, updatedAt: nowIso } : t
          )
        );
        markLocalMutation(`task:${taskId}`);

        if (firebaseUser) {
          try {
            await runTransaction(db, async (tx) => {
              const taskRef = doc(db, 'tasks', taskId);
              const snap = await tx.get(taskRef);
              if (!snap.exists()) return;
              const current = snap.data() as WorkspaceTask;
              if (current.creatorId !== profile.uid) return;
              const finalIds = Array.from(
                new Set([current.creatorId, ...mergedMembers])
              ).slice(0, 20);
              tx.update(taskRef, {
                memberIds: finalIds,
                updatedAt: serverTimestamp(),
              });
            });
            const addedRecipients = mergedMembers.filter(
              (m) => m !== profile.uid && !target.memberIds.includes(m)
            );
            if (addedRecipients.length > 0) {
              void firebaseUser.getIdToken().then((idTok) =>
                sendRemotePushAlert(idTok, {
                  recipientUids: addedRecipients,
                  title: 'Added to Schedule',
                  body: `${profile.name} added you to "${target.title}" (${target.date} ${target.startTime})`,
                  kind: 'added_to_schedule',
                  targetView: 'today',
                  taskId,
                  taskDate: target.date,
                })
              );
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
          }
        }
      },
      undefined
    );
  };

  const handleAddTaskNote = async (payload: {
    taskId: string;
    content: string;
    proofType: 'none' | 'photo' | 'document';
    proofName?: string;
    proofUrl?: string;
  }) => {
    if (!profile) return;
    const limitCheck = appRateLimiter.checkAndRecord(`note:${profile.uid}`, 20, 60_000);
    if (!limitCheck.allowed) return;

    const id = makeId('note');
    const note: TaskNote = {
      id,
      taskId: payload.taskId,
      authorId: profile.uid,
      authorName: profile.name,
      content: payload.content,
      proofType: payload.proofType,
      ...(payload.proofName ? { proofName: payload.proofName } : {}),
      ...(payload.proofUrl ? { proofUrl: payload.proofUrl } : {}),
      createdAt: new Date().toISOString(),
    };

    setNotesByTask((prev) => ({
      ...prev,
      [payload.taskId]: [...(prev[payload.taskId] || []), note],
    }));
    markLocalMutation(`note:${id}`);

    if (firebaseUser) {
      try {
        await setDoc(doc(db, 'tasks', payload.taskId, 'notes', id), {
          ...sanitizeOptional(note as unknown as Record<string, unknown>),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `tasks/${payload.taskId}/notes/${id}`);
      }
    }
  };

  const handleStartDirectChat = async (member: DirectoryMember): Promise<string> => {
    if (!profile || !firebaseUser) return '';
    const deterministicId = makeDirectChatId(profile.uid, member.uid);

    return runWithOpLock(
      `dm:${deterministicId}`,
      async () => {
        const existing = threads.find(
          (t) =>
            t.id === deterministicId ||
            (t.type === 'direct' &&
              t.memberIds.includes(profile.uid) &&
              t.memberIds.includes(member.uid))
        );
        if (existing) {
          if (existing.archivedBy.includes(profile.uid)) {
            await handleToggleArchiveChat(existing.id);
          }
          return existing.id;
        }

        const nowIso = new Date().toISOString();
        const newThread: ChatThread = {
          id: deterministicId,
          type: 'direct',
          name: member.name,
          description: `Direct conversation with ${member.name}`,
          photoUrl: member.photoUrl,
          creatorId: profile.uid,
          memberIds: [profile.uid, member.uid],
          adminIds: [profile.uid, member.uid],
          archivedBy: [],
          mutedBy: [],
          unreadCount: 0,
          lastMessageText: 'Start a conversation...',
          lastMessageSenderId: profile.uid,
          lastMessageStatus: 'sent',
          lastMessageAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          expiresAt: computeExpiryIso(),
        };

        try {
          const chatRef = doc(db, 'chats', deterministicId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(chatRef);
            if (snap.exists()) {
              const current = snap.data() as ChatThread;
              if (current.archivedBy?.includes(profile.uid)) {
                tx.update(chatRef, {
                  archivedBy: toggleUserInList(current.archivedBy, profile.uid),
                  updatedAt: serverTimestamp(),
                });
              }
            } else {
              tx.set(chatRef, {
                ...newThread,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `chats/${deterministicId}`);
        }

        return deterministicId;
      },
      existingThreadIdFallback(threads, deterministicId, profile.uid, member.uid)
    );
  };

  const handleSendContactRequest = async (targetUid: string) => {
    if (!profile || !firebaseUser || targetUid === profile.uid || connectedUids.includes(targetUid)) return;
    const limitCheck = appRateLimiter.checkAndRecord(`req:${profile.uid}`, 10, 60_000);
    if (!limitCheck.allowed) return;

    const reqId = makeContactRequestId(profile.uid, targetUid);
    markLocalMutation(`req:${reqId}`);
    await runWithOpLock(
      `send_req:${reqId}`,
      async () => {
        try {
          const reqRef = doc(db, 'contactRequests', reqId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(reqRef);
            if (!snap.exists()) {
              const participantIds = [profile.uid, targetUid].sort();
              tx.set(reqRef, {
                id: reqId,
                fromUid: profile.uid,
                toUid: targetUid,
                participantIds,
                status: 'pending',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              return;
            }
            const data = snap.data() as ContactRequest;
            if (data.status === 'declined') {
              tx.update(reqRef, {
                fromUid: profile.uid,
                toUid: targetUid,
                status: 'pending',
                updatedAt: serverTimestamp(),
              });
            }
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `contactRequests/${reqId}`);
        }
      },
      undefined
    );
  };

  const handleRespondContactRequest = async (requestId: string, accept: boolean) => {
    if (!profile || !firebaseUser) return;

    markLocalMutation(`req:${requestId}`);
    await runWithOpLock(
      `respond_req:${requestId}`,
      async () => {
        const localReq = contactRequests.find((r) => r.id === requestId);
        let resolvedOtherUid = localReq
          ? localReq.fromUid === profile.uid
            ? localReq.toUid
            : localReq.fromUid
          : '';

        try {
          const reqRef = doc(db, 'contactRequests', requestId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(reqRef);
            if (!snap.exists()) return;
            const current = snap.data() as ContactRequest;
            if (current.status !== 'pending' || current.toUid !== profile.uid) return;
            resolvedOtherUid = current.fromUid;
            tx.update(reqRef, {
              status: accept ? 'accepted' : 'declined',
              updatedAt: serverTimestamp(),
            });
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `contactRequests/${requestId}`);
        }

        if (accept && resolvedOtherUid) {
          const member = directory.find((m) => m.uid === resolvedOtherUid);
          if (member) {
            await handleStartDirectChat(member);
          }
        }
      },
      undefined
    );
  };

  const handleCreateCommunity = async (payload: {
    name: string;
    description: string;
    photoUrl: string;
    memberIds: string[];
  }): Promise<string> => {
    if (!profile || !firebaseUser) return '';
    const limitCheck = appRateLimiter.checkAndRecord(`comm:${profile.uid}`, 8, 60_000);
    if (!limitCheck.allowed) return '';

    const id = makeId('comm');
    const welcomeId = makeId('msg');
    markLocalMutation(`chat:${id}`);
    return runWithOpLock(
      `create_comm:${payload.name.trim().toLowerCase()}`,
      async () => {
        const nowIso = new Date().toISOString();
        const uniqueMembers = Array.from(new Set([profile.uid, ...payload.memberIds]));
        const newThread: ChatThread = {
          id,
          type: 'community',
          name: payload.name,
          description: payload.description,
          photoUrl: payload.photoUrl,
          creatorId: profile.uid,
          memberIds: uniqueMembers,
          leftMemberIds: [],
          adminIds: [profile.uid],
          archivedBy: [],
          mutedBy: [],
          unreadCount: 0,
          lastMessageText: `${profile.name} created this community`,
          lastMessageSenderId: profile.uid,
          lastMessageStatus: 'read',
          lastMessageAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          expiresAt: computeExpiryIso(),
        };

        const welcomeMessage: ChatMessage = {
          id: welcomeId,
          chatId: id,
          senderId: profile.uid,
          senderName: profile.name,
          text: `Welcome to ${payload.name}!`,
          kind: 'text',
          status: 'read',
          readBy: [profile.uid],
          createdAt: nowIso,
          expiresAt: computeExpiryIso(),
        };

        try {
          await setDoc(doc(db, 'chats', id), {
            ...newThread,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(doc(db, 'chats', id, 'messages', welcomeId), {
            ...welcomeMessage,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `chats/${id}`);
        }

        return id;
      },
      ''
    );
  };

  const handleSendMessage = async (payload: {
    chatId: string;
    text: string;
    kind: MessageKind;
    attachment?: ChatAttachment;
  }) => {
    if (!profile) return;
    const limitCheck = appRateLimiter.checkAndRecord(`msg:${profile.uid}`, 30, 30_000);
    if (!limitCheck.allowed) return;

    const msgId = makeId('msg');
    const nowIso = new Date().toISOString();
    const thread = threads.find((t) => t.id === payload.chatId);
    const otherUid = thread?.memberIds.find((id) => id !== profile.uid);
    const otherMember = directory.find((m) => m.uid === otherUid);
    const initialStatus = otherMember && !isMemberOnline(otherMember) ? 'sent' : 'delivered';
    const nextUnreadCount =
      thread?.lastMessageSenderId === profile.uid ? (thread?.unreadCount ?? 0) + 1 : 1;

    const cleanAttachment = payload.attachment
      ? (sanitizeOptional(payload.attachment as unknown as Record<string, unknown>) as unknown as ChatAttachment)
      : undefined;

    const newMsg: ChatMessage = {
      id: msgId,
      chatId: payload.chatId,
      senderId: profile.uid,
      senderName: profile.name,
      text: payload.text,
      kind: payload.kind,
      status: initialStatus,
      readBy: [profile.uid],
      ...(cleanAttachment ? { attachment: cleanAttachment } : {}),
      createdAt: nowIso,
      expiresAt: computeExpiryIso(),
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [payload.chatId]: pruneExpiredMessages([...(prev[payload.chatId] || []), newMsg]),
    }));

    setThreads((prev) =>
      prev.map((t) =>
        t.id === payload.chatId
          ? {
              ...t,
              lastMessageText: payload.text,
              lastMessageSenderId: profile.uid,
              lastMessageStatus: initialStatus,
              lastMessageAt: nowIso,
              updatedAt: nowIso,
            }
          : t
      )
    );

    markLocalMutation(`chat:${payload.chatId}`);
    if (firebaseUser) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'chats', payload.chatId, 'messages', msgId), {
          ...sanitizeOptional(newMsg as unknown as Record<string, unknown>),
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'chats', payload.chatId), {
          lastMessageText: payload.text.slice(0, 290),
          lastMessageSenderId: profile.uid,
          lastMessageStatus: initialStatus,
          lastMessageAt: nowIso,
          unreadCount: nextUnreadCount,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        const recipients = (thread?.memberIds || []).filter(
          (uid) =>
            uid !== profile.uid &&
            !(thread?.mutedBy || []).includes(uid) &&
            !(thread?.leftMemberIds || []).includes(uid)
        );
        if (recipients.length > 0) {
          void firebaseUser.getIdToken().then((idTok) =>
            sendRemotePushAlert(idTok, {
              recipientUids: recipients,
              title: thread?.type === 'community' ? thread.name : profile.name,
              body:
                thread?.type === 'community'
                  ? `${profile.name}: ${payload.text}`
                  : payload.text,
              kind: 'incoming_message',
              targetView: 'messages',
              chatId: payload.chatId,
            })
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${payload.chatId}/messages/${msgId}`);
      }
    }
  };

  const handleToggleArchiveChat = async (chatId: string) => {
    if (!profile) return;
    await runWithOpLock(
      `archive:${chatId}`,
      async () => {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === chatId
              ? { ...t, archivedBy: toggleUserInList(t.archivedBy, profile.uid) }
              : t
          )
        );
        if (firebaseUser) {
          try {
            const chatRef = doc(db, 'chats', chatId);
            await runTransaction(db, async (tx) => {
              const snap = await tx.get(chatRef);
              if (!snap.exists()) return;
              const current = snap.data() as ChatThread;
              tx.update(chatRef, {
                archivedBy: toggleUserInList(current.archivedBy || [], profile.uid),
                updatedAt: serverTimestamp(),
              });
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
          }
        }
      },
      undefined
    );
  };

  const handleToggleMuteChat = async (chatId: string) => {
    if (!profile) return;
    await runWithOpLock(
      `mute:${chatId}`,
      async () => {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === chatId ? { ...t, mutedBy: toggleUserInList(t.mutedBy, profile.uid) } : t
          )
        );
        if (firebaseUser) {
          try {
            const chatRef = doc(db, 'chats', chatId);
            await runTransaction(db, async (tx) => {
              const snap = await tx.get(chatRef);
              if (!snap.exists()) return;
              const current = snap.data() as ChatThread;
              tx.update(chatRef, {
                mutedBy: toggleUserInList(current.mutedBy || [], profile.uid),
                updatedAt: serverTimestamp(),
              });
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
          }
        }
      },
      undefined
    );
  };

  const handleDeleteChat = async (chatId: string) => {
    if (!profile) return;
    const thread = threads.find((t) => t.id === chatId);
    setThreads((prev) => prev.filter((t) => t.id !== chatId));

    if (firebaseUser && thread) {
      const canDeleteWhole =
        thread.creatorId === profile.uid || thread.adminIds.includes(profile.uid);
      if (canDeleteWhole) {
        try {
          await deleteDoc(doc(db, 'chats', chatId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `chats/${chatId}`);
        }
      } else {
        await handleToggleArchiveChat(chatId);
      }
    }
  };

  const handleCommunityMemberAction = async (
    chatId: string,
    targetUid: string,
    action: 'make_admin' | 'make_member' | 'kick'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!profile || !firebaseUser) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `member_action:${chatId}:${targetUid}`,
      async () => {
        try {
          let txResult: { ok: boolean; error?: string } = { ok: true };
          const chatRef = doc(db, 'chats', chatId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(chatRef);
            if (!snap.exists()) {
              txResult = { ok: false, error: 'Community not found.' };
              return;
            }
            const latest = snap.data() as ChatThread;
            const result = applyCommunityMemberAction(latest, profile.uid, targetUid, action);
            if (!result.ok) {
              txResult = { ok: false, error: result.error };
              return;
            }
            tx.update(chatRef, {
              memberIds: result.nextMemberIds,
              adminIds: result.nextAdminIds,
              updatedAt: serverTimestamp(),
            });
          });
          return txResult;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
        }
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleLeaveCommunity = async (chatId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!profile || !firebaseUser) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `leave:${chatId}`,
      async () => {
        try {
          let txResult: { ok: boolean; error?: string } = { ok: true };
          const chatRef = doc(db, 'chats', chatId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(chatRef);
            if (!snap.exists()) {
              txResult = { ok: false, error: 'Community not found.' };
              return;
            }
            const latest = snap.data() as ChatThread;
            const result = applyLeaveCommunity(latest, profile.uid);
            if (!result.ok) {
              txResult = { ok: false, error: result.error };
              return;
            }
            tx.update(chatRef, {
              leftMemberIds: result.nextLeftMemberIds,
              adminIds: result.nextAdminIds,
              updatedAt: serverTimestamp(),
            });
          });
          return txResult;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
        }
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleAddCommunityMember = async (
    chatId: string,
    targetUid: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!profile || !firebaseUser) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `add_member:${chatId}:${targetUid}`,
      async () => {
        try {
          let txResult: { ok: boolean; error?: string } = { ok: true };
          const chatRef = doc(db, 'chats', chatId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(chatRef);
            if (!snap.exists()) {
              txResult = { ok: false, error: 'Community not found.' };
              return;
            }
            const latest = snap.data() as ChatThread;
            const result = applyAddCommunityMember(latest, profile.uid, targetUid);
            if (!result.ok) {
              txResult = { ok: false, error: result.error };
              return;
            }
            tx.update(chatRef, {
              memberIds: result.nextMemberIds,
              leftMemberIds: result.nextLeftMemberIds,
              updatedAt: serverTimestamp(),
            });
          });
          return txResult;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
        }
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleEditMessage = async (
    chatId: string,
    messageId: string,
    nextText: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!profile || !firebaseUser) {
      return { ok: false, error: 'You must be signed in to edit messages.' };
    }
    const trimmed = nextText.trim();
    if (!trimmed) {
      return { ok: false, error: 'Message cannot be empty.' };
    }
    const existingList = messagesByChat[chatId] || [];
    const targetMsg = existingList.find((m) => m.id === messageId);
    if (!targetMsg) {
      return { ok: false, error: 'Message not found.' };
    }
    if (!canEditChatMessage(targetMsg, profile.uid)) {
      return { ok: false, error: 'Messages can only be edited within 1 minute of sending.' };
    }

    const editedIso = new Date().toISOString();
    const isLatest = existingList[existingList.length - 1]?.id === messageId;

    setMessagesByChat((prev) => ({
      ...prev,
      [chatId]: (prev[chatId] || []).map((m) =>
        m.id === messageId ? { ...m, text: trimmed, editedAt: editedIso } : m
      ),
    }));
    if (isLatest) {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === chatId ? { ...t, lastMessageText: trimmed.slice(0, 290) } : t
        )
      );
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'chats', chatId, 'messages', messageId), {
        text: trimmed.slice(0, 1500),
        editedAt: editedIso,
      });
      if (isLatest) {
        batch.update(doc(db, 'chats', chatId), {
          lastMessageText: trimmed.slice(0, 290),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return { ok: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
      return { ok: false, error: 'Editing is only allowed within 1 minute of sending.' };
    }
  };

  const handleUpdateCommunityDescription = async (
    chatId: string,
    description: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!profile || !firebaseUser) {
      return { ok: false, error: 'You must be signed in.' };
    }
    const target = threads.find((t) => t.id === chatId);
    if (!target || target.type !== 'community') {
      return { ok: false, error: 'Community not found.' };
    }
    if (!canManageCommunity(target, profile.uid)) {
      return { ok: false, error: 'Only community admins can edit the description.' };
    }
    const cleaned = description.trim().slice(0, 400);
    setThreads((prev) =>
      prev.map((t) => (t.id === chatId ? { ...t, description: cleaned } : t))
    );
    try {
      await updateDoc(doc(db, 'chats', chatId), {
        description: cleaned,
        updatedAt: serverTimestamp(),
      });
      return { ok: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
      return { ok: false, error: 'Failed to update description.' };
    }
  };

  const handleMarkChatRead = useCallback(
    (chatId: string) => {
      const target = threads.find((t) => t.id === chatId);
      setThreads((prev) =>
        prev.map((t) => (t.id === chatId ? { ...t, unreadCount: 0 } : t))
      );
      if (
        firebaseUser &&
        target &&
        target.unreadCount > 0 &&
        target.lastMessageSenderId !== firebaseUser.uid
      ) {
        void updateDoc(doc(db, 'chats', chatId), {
          unreadCount: 0,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [threads, firebaseUser]
  );

  const directoryLookupMap = useMemo(
    () => new Map(directory.map((m) => [m.uid, m])),
    [directory]
  );

  const visibleDirectory = useMemo(() => {
    const uid = profile?.uid || activeUid || '';
    return directory.filter((m) => canViewDirectoryMember(m, uid));
  }, [directory, profile?.uid, activeUid]);

  const visibleThreads = useMemo(() => {
    const uid = profile?.uid || activeUid || '';
    return threads.filter((t) => isThreadVisibleToUser(t, uid, directoryLookupMap));
  }, [threads, directoryLookupMap, profile?.uid, activeUid]);

  const visibleConnectedUids = useMemo(() => {
    const uid = profile?.uid || activeUid || '';
    return connectedUids.filter((peerUid) => {
      const peer = directoryLookupMap.get(peerUid);
      return !peer || canViewDirectoryMember(peer, uid);
    });
  }, [connectedUids, directoryLookupMap, profile?.uid, activeUid]);

  const visibleContactRequests = useMemo(() => {
    const uid = profile?.uid || activeUid || '';
    return contactRequests.filter((req) => {
      const peerUid = req.fromUid === uid ? req.toUid : req.fromUid;
      const peer = directoryLookupMap.get(peerUid);
      return !peer || canViewDirectoryMember(peer, uid);
    });
  }, [contactRequests, directoryLookupMap, profile?.uid, activeUid]);

  const unreadMessagesCount = useMemo(
    () =>
      visibleThreads
        .filter((t) => !t.archivedBy.includes(profile?.uid || ''))
        .reduce((acc, t) => acc + getUnreadCountForUser(t, profile?.uid || ''), 0),
    [visibleThreads, profile?.uid]
  );

  const selectedTaskDetail = useMemo(
    () => tasks.find((t) => t.id === selectedTaskDetailId) || null,
    [tasks, selectedTaskDetailId]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F6FA] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 rounded-2xl bg-[#435DF9] animate-pulse mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-600">Loading Flow Workspace...</p>
        </div>
      </div>
    );
  }

  if (needsEmailVerification && firebaseUser) {
    return (
      <AuthOnboarding
        mode="verify_email"
        initialEmail={firebaseUser.email || ''}
        loading={authLoading}
        authError={authError}
        onGoogleLogin={handleGoogleLogin}
        onEmailLogin={handleEmailLogin}
        onForgotPassword={handleForgotPassword}
        onResendVerification={handleResendVerification}
        onRefreshVerification={handleRefreshVerification}
        onSignOutToLogin={handleLogout}
        onCompleteOnboarding={handleCompleteOnboarding}
      />
    );
  }

  if (!profile && !needsOnboarding) {
    return (
      <AuthOnboarding
        mode="login"
        loading={authLoading}
        authError={authError}
        onGoogleLogin={handleGoogleLogin}
        onEmailLogin={handleEmailLogin}
        onForgotPassword={handleForgotPassword}
        onCompleteOnboarding={handleCompleteOnboarding}
      />
    );
  }

  if (needsOnboarding || !profile) {
    return (
      <AuthOnboarding
        mode="onboarding"
        initialEmail={firebaseUser?.email || ''}
        initialName={firebaseUser?.displayName || ''}
        loading={authLoading}
        authError={authError}
        onGoogleLogin={handleGoogleLogin}
        onEmailLogin={handleEmailLogin}
        onForgotPassword={handleForgotPassword}
        onSignOutToLogin={handleLogout}
        onCompleteOnboarding={handleCompleteOnboarding}
      />
    );
  }

  return (
    <div
      className={`${
        activeView === 'messages' ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } flex bg-[#F5F6FA] text-slate-900`}
    >
      <NavigationChrome
        activeView={activeView}
        unreadMessagesCount={unreadMessagesCount}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectView={navigateToView}
      />

      <div
        key={activeView}
        className={`flex-1 min-w-0 flex flex-col animate-page-enter ${
          activeView === 'messages' ? 'h-[100dvh] min-h-0 overflow-hidden' : ''
        }`}
      >
        {activeView === 'schedule' && (
          <ScheduleView
            profile={profile}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={tasks}
            directory={visibleDirectory}
            connectedUids={visibleConnectedUids}
            divisions={divisions}
            onAddDivision={(divName) =>
              setDivisions((prev) => {
                const next = prev.includes(divName) ? prev : [...prev, divName];
                try {
                  window.localStorage.setItem('flow_workspace_divisions_v1', JSON.stringify(next));
                } catch {
                  // ignore storage errors
                }
                return next;
              })
            }
            onDeleteDivision={(divName) =>
              setDivisions((prev) => {
                if (prev.length <= 1) return prev;
                const next = prev.filter((d) => d !== divName);
                try {
                  window.localStorage.setItem('flow_workspace_divisions_v1', JSON.stringify(next));
                } catch {
                  // ignore storage errors
                }
                return next;
              })
            }
            onCreateTask={handleCreateTask}
            onOpenTaskDetail={(task) => setSelectedTaskDetailId(task.id)}
            onShareTask={handleShareTaskMembers}
            onOpenNav={() => setMobileNavOpen(true)}
            onOpenProfile={() => navigateToView('profile')}
            externalOpenNewSchedule={pendingOpenNewSchedule}
            onExternalOpenNewScheduleHandled={() => setPendingOpenNewSchedule(false)}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'activity' && (
          <ActivityView
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={tasks}
            notesByTask={notesByTask}
            directory={visibleDirectory}
            onOpenTaskDetail={(task) => setSelectedTaskDetailId(task.id)}
            onNavigateView={navigateToView}
            onOpenNav={() => setMobileNavOpen(true)}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'today' && (
          <TodaysTaskView
            currentUid={profile.uid}
            tasks={tasks}
            directory={visibleDirectory}
            connectedUids={visibleConnectedUids}
            onNavigateView={navigateToView}
            onOpenNav={() => setMobileNavOpen(true)}
            onOpenNewTask={() => navigateToView('schedule')}
            onOpenTaskDetail={(task) => setSelectedTaskDetailId(task.id)}
            onUpdateStatus={handleUpdateTaskStatus}
            onDeleteTask={handleDeleteTask}
            onShareTask={handleShareTaskMembers}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'messages' && (
          <MessagesView
            currentUid={profile.uid}
            threads={visibleThreads}
            messagesByChat={messagesByChat}
            directory={visibleDirectory}
            contacts={contacts}
            connectedUids={visibleConnectedUids}
            contactRequests={visibleContactRequests}
            onOpenNav={() => setMobileNavOpen(true)}
            onNavigateView={navigateToView}
            onStartDirectChat={handleStartDirectChat}
            onSendContactRequest={handleSendContactRequest}
            onRespondContactRequest={handleRespondContactRequest}
            onCreateCommunity={handleCreateCommunity}
            onSendMessage={handleSendMessage}
            onEditMessage={handleEditMessage}
            onToggleArchiveChat={handleToggleArchiveChat}
            onToggleMuteChat={handleToggleMuteChat}
            onDeleteChat={handleDeleteChat}
            onCommunityMemberAction={handleCommunityMemberAction}
            onLeaveCommunity={handleLeaveCommunity}
            onAddCommunityMember={handleAddCommunityMember}
            onUpdateCommunityDescription={handleUpdateCommunityDescription}
            onMarkChatRead={handleMarkChatRead}
            onActiveChatChange={setActiveChatId}
            externalSelectChatId={pendingOpenChatId}
            onExternalChatHandled={() => setPendingOpenChatId(null)}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'profile' && (
          <ProfileView
            profile={profile}
            directory={visibleDirectory}
            onUpdateProfile={handleUpdateProfile}
            onUpdateCredentials={handleUpdateCredentials}
            onSendResetEmail={handleSendResetEmail}
            onLogout={handleLogout}
            onDeleteAccount={handleDeleteAccount}
            onOpenNav={() => setMobileNavOpen(true)}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}
      </div>

      {selectedTaskDetail && (
        <TaskDetailModal
          task={selectedTaskDetail}
          currentUid={profile.uid}
          currentUserName={profile.name}
          notes={notesByTask[selectedTaskDetail.id] || []}
          directory={visibleDirectory}
          onClose={() => setSelectedTaskDetailId(null)}
          onUpdateStatus={handleUpdateTaskStatus}
          onDeleteTask={handleDeleteTask}
          onAddNote={handleAddTaskNote}
        />
      )}

      {availableUpdate && !updateDismissed && (
        <ModalPortal>
          <div className="fixed inset-0 h-[100dvh] z-[75] bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-overlay-in">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="App Update Available"
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl p-6 shadow-2xl space-y-4 animate-sheet-up"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block px-2.5 py-1 rounded-full bg-[#EEF1FF] text-[#435DF9] text-[11px] font-bold">
                    Update Tersedia · v{availableUpdate.version}
                  </span>
                  <h4 className="text-base font-bold text-slate-900 mt-2">
                    Perbarui Flow Workspace
                  </h4>
                </div>
                {updateProgress?.status !== 'downloading' && (
                  <button
                    type="button"
                    aria-label="Tutup pengingat update"
                    onClick={() => setUpdateDismissed(true)}
                    className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {availableUpdate.notes ||
                  'Versi terbaru sudah siap dengan perbaikan dan peningkatan performa.'}
              </p>

              {updateProgress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>{updateProgress.message || 'Memproses pembaruan...'}</span>
                    {updateProgress.status === 'downloading' && (
                      <span className="tabular-nums">{updateProgress.progress}%</span>
                    )}
                  </div>
                  {updateProgress.status === 'downloading' && (
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#435DF9] rounded-full transition-all duration-200"
                        style={{ width: `${Math.max(5, updateProgress.progress)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                {updateProgress?.status !== 'downloading' && (
                  <button
                    type="button"
                    onClick={() => setUpdateDismissed(true)}
                    className="flex-1 min-h-[46px] rounded-2xl border border-slate-200 text-xs font-bold text-slate-600"
                  >
                    Nanti
                  </button>
                )}
                <button
                  type="button"
                  disabled={updateProgress?.status === 'downloading'}
                  onClick={() => {
                    if (isNativeAndroid()) {
                      const started = triggerNativeApkUpdate(availableUpdate.apkUrl);
                      if (!started) {
                        window.open(availableUpdate.apkUrl, '_blank', 'noopener,noreferrer');
                      }
                    } else {
                      window.location.reload();
                    }
                  }}
                  className="flex-1 min-h-[46px] rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs font-bold disabled:opacity-60 transition-colors"
                >
                  {updateProgress?.status === 'downloading'
                    ? `Mengunduh ${updateProgress.progress}%`
                    : isNativeAndroid()
                      ? 'Perbarui & Instal'
                      : 'Muat Ulang Versi Baru'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {foregroundBanner && (
        <ModalPortal lockScroll={false}>
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-2rem)] max-w-md animate-slide-down">
            <div className="bg-white border border-slate-200/90 shadow-xl rounded-2xl p-3.5 flex items-start gap-3">
              <button
                type="button"
                onClick={() => handleNotificationNavigate(foregroundBanner)}
                className="flex items-start gap-3 min-w-0 flex-1 text-left"
              >
                <span className="w-9 h-9 rounded-xl bg-[#EEF1FF] text-[#435DF9] flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {foregroundBanner.title}
                  </p>
                  <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">
                    {foregroundBanner.body}
                  </p>
                </div>
              </button>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setForegroundBanner(null)}
                className="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-400 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

function existingThreadIdFallback(
  threads: ChatThread[],
  deterministicId: string,
  uidA: string,
  uidB: string
): string {
  const found = threads.find(
    (t) =>
      t.id === deterministicId ||
      (t.type === 'direct' && t.memberIds.includes(uidA) && t.memberIds.includes(uidB))
  );
  return found?.id || deterministicId;
}

export default function App() {
  return (
    <ErrorBoundary>
      <FlowWorkspaceApp />
    </ErrorBoundary>
  );
}
