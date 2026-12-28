/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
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
  AVATAR_MARTIN,
  createSeedChats,
  createSeedConnectedUids,
  createSeedContactRequests,
  createSeedContacts,
  createSeedDirectory,
  createSeedNotes,
  createSeedTasks,
  DEFAULT_DIVISIONS,
  getTodayIso,
  isSeedChatId,
  isSeedTaskId,
} from './data/seedData';
import {
  applyAddCommunityMember,
  applyCommunityMemberAction,
  applyLeaveCommunity,
  canDeleteTask,
  computeExpiryIso,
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
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthOnboarding } from './components/AuthOnboarding';
import { NavigationChrome } from './components/NavigationChrome';
import { ScheduleView } from './components/ScheduleView';
import { ActivityView } from './components/ActivityView';
import { TodaysTaskView } from './components/TodaysTaskView';
import { MessagesView } from './components/MessagesView';
import { ProfileView } from './components/ProfileView';
import { TaskDetailModal } from './components/TaskDetailModal';

const DEMO_UID = 'demo_martin_uid';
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

function createDefaultDemoProfile(): UserProfile {
  const nowIso = new Date().toISOString();
  return {
    uid: DEMO_UID,
    name: 'Martin Pratama',
    division: 'PFA MART',
    company: 'Flow Retail Group',
    phone: '+62 812-8890-1120',
    email: 'martin@flowworkspace.id',
    jobTitle: 'Product Operations Lead',
    photoUrl: AVATAR_MARTIN,
    onboardingCompleted: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function FlowWorkspaceApp() {
  const autostartDemo = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const [authReady, setAuthReady] = useState(autostartDemo);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(autostartDemo);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(
    autostartDemo ? createDefaultDemoProfile() : null
  );
  const [needsOnboarding, setNeedsOnboarding] = useState(false);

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

  const [directory, setDirectory] = useState<DirectoryMember[]>(() =>
    createSeedDirectory(DEMO_UID, createDefaultDemoProfile())
  );
  const [contacts, setContacts] = useState<PersonalContact[]>(() => createSeedContacts(DEMO_UID));
  const [connectedUids, setConnectedUids] = useState<string[]>(() => createSeedConnectedUids());
  const [contactRequests, setContactRequests] = useState<ContactRequest[]>(() =>
    createSeedContactRequests(DEMO_UID)
  );
  const [tasks, setTasks] = useState<WorkspaceTask[]>(() =>
    pruneExpiredTasks(createSeedTasks(DEMO_UID))
  );
  const [notesByTask, setNotesByTask] = useState<Record<string, TaskNote[]>>(() =>
    createSeedNotes()
  );

  const initialChats = useMemo(() => createSeedChats(DEMO_UID), []);
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    pruneExpiredThreads(initialChats.threads)
  );
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>(
    initialChats.messagesByChat
  );

  const [selectedTaskDetailId, setSelectedTaskDetailId] = useState<string | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const inFlightOpsRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    if (typeof window === 'undefined' || !profile || needsOnboarding) return;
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
  }, [profile, needsOnboarding]);

  // Complete pending mobile / WebView Google OAuth redirect result on startup
  useEffect(() => {
    void getRedirectResult(auth).catch((error: unknown) => {
      const code = (error as { code?: string })?.code || '';
      if (code && code !== 'auth/no-current-user') {
        setAuthError('Google sign-in redirect did not complete. Please try again.');
      }
    });
  }, []);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setIsDemoMode(false);
        const userRef = doc(db, 'users', user.uid);
        try {
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            const raw = snap.data() as UserProfile;
            const normalized: UserProfile = {
              ...raw,
              createdAt: toIsoString(raw.createdAt),
              updatedAt: toIsoString(raw.updatedAt),
            };
            setProfile(normalized);
            setNeedsOnboarding(!normalized.onboardingCompleted);
          } else {
            setProfile(null);
            setNeedsOnboarding(true);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      } else if (!autostartDemo) {
        setProfile(null);
        setNeedsOnboarding(false);
        setTasks([]);
        setNotesByTask({});
        setThreads([]);
        setMessagesByChat({});
        setDirectory([]);
        setContacts([]);
        setContactRequests([]);
        setConnectedUids([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [autostartDemo]);

  // Subscribe to Firestore collections when signed in and onboarding complete
  const activeUid = firebaseUser?.uid || null;
  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || isDemoMode) return;

    const tasksQuery = query(
      collection(db, 'tasks'),
      where('memberIds', 'array-contains', activeUid),
      limit(60)
    );
    const unsubTasks = onSnapshot(
      tasksQuery,
      (snap) => {
        const loaded: WorkspaceTask[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as WorkspaceTask;
          loaded.push({
            ...data,
            id: docSnap.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          });
        });
        setTasks(pruneExpiredTasks(loaded));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'tasks');
      }
    );

    const chatsQuery = query(
      collection(db, 'chats'),
      where('memberIds', 'array-contains', activeUid),
      limit(40)
    );
    const unsubChats = onSnapshot(
      chatsQuery,
      (snap) => {
        const loaded: ChatThread[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as ChatThread;
          loaded.push({
            ...data,
            id: docSnap.id,
            unreadCount: data.unreadCount ?? 0,
            lastMessageAt: toIsoString(data.lastMessageAt, toIsoString(data.updatedAt)),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          });
        });
        setThreads(pruneExpiredThreads(loaded));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'chats');
      }
    );

    const directoryQuery = query(collection(db, 'directory'), limit(100));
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

    const requestsQuery = query(
      collection(db, 'contactRequests'),
      where('participantIds', 'array-contains', activeUid),
      limit(100)
    );
    const unsubRequests = onSnapshot(
      requestsQuery,
      (snap) => {
        const reqs: ContactRequest[] = [];
        const acceptedPeerIds = new Set<string>();
        snap.forEach((docSnap) => {
          const data = docSnap.data() as ContactRequest;
          const normalized: ContactRequest = {
            ...data,
            id: docSnap.id,
            createdAt: toIsoString(data.createdAt),
          };
          reqs.push(normalized);
          if (normalized.status === 'accepted') {
            const peer = normalized.fromUid === activeUid ? normalized.toUid : normalized.fromUid;
            if (peer) acceptedPeerIds.add(peer);
          }
        });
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
  }, [authReady, activeUid, needsOnboarding, isDemoMode]);

  // Real-time online presence heartbeat across devices
  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || isDemoMode) return;

    const markPresence = (online: boolean) => {
      const nowLabel = online
        ? 'Online'
        : `Last seen today at ${new Date().toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          })}`;
      void updateDoc(doc(db, 'directory', activeUid), {
        online,
        lastSeen: nowLabel,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    markPresence(true);
    const onVisibility = () => {
      markPresence(document.visibilityState === 'visible');
    };
    const onPageHide = () => markPresence(false);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [authReady, activeUid, needsOnboarding, isDemoMode]);

  // Real-time messages subcollection listener for currently open chat room
  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || isDemoMode || !activeChatId) return;
    if (isSeedChatId(activeChatId)) return;

    const msgsQuery = query(collection(db, 'chats', activeChatId, 'messages'), limit(150));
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
          for (const unreadMsg of toMarkRead.slice(0, 20)) {
            batch.update(doc(db, 'chats', activeChatId, 'messages', unreadMsg.id), {
              status: 'read',
              readBy: arrayUnion(activeUid),
            });
          }
          batch.update(doc(db, 'chats', activeChatId), {
            unreadCount: 0,
            updatedAt: serverTimestamp(),
          });
          void batch.commit().catch(() => {});
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/messages`);
      }
    );

    return unsub;
  }, [authReady, activeUid, needsOnboarding, isDemoMode, activeChatId]);

  // Real-time task notes subcollection listener for open task detail & visible date tasks
  const syncedNoteTaskIds = useMemo(() => {
    const ids = new Set<string>();
    if (selectedTaskDetailId && !isSeedTaskId(selectedTaskDetailId)) {
      ids.add(selectedTaskDetailId);
    }
    for (const task of tasks) {
      if (task.date === selectedDate && !isSeedTaskId(task.id) && ids.size < 15) {
        ids.add(task.id);
      }
    }
    return Array.from(ids);
  }, [selectedTaskDetailId, tasks, selectedDate]);

  useEffect(() => {
    if (!authReady || !activeUid || needsOnboarding || isDemoMode || syncedNoteTaskIds.length === 0) {
      return;
    }
    const unsubs: Unsubscribe[] = syncedNoteTaskIds.map((taskId) => {
      const notesQuery = query(collection(db, 'tasks', taskId, 'notes'), limit(100));
      return onSnapshot(
        notesQuery,
        (snap) => {
          const loaded: TaskNote[] = [];
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as TaskNote;
            loaded.push({
              ...raw,
              id: docSnap.id,
              createdAt: toIsoString(raw.createdAt),
            });
          });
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
  }, [authReady, activeUid, needsOnboarding, isDemoMode, syncedNoteTaskIds]);

  const handleGoogleLogin = async () => {
    const limitCheck = appRateLimiter.checkAndRecord('auth_google', 6, 60_000);
    if (!limitCheck.allowed) {
      setAuthError('Too many sign-in attempts. Please wait a moment and try again.');
      return;
    }

    setAuthError(null);
    setAuthLoading(true);
    try {
      const isCapacitorWebView = Boolean(
        typeof window !== 'undefined' &&
          (window as unknown as { Capacitor?: unknown }).Capacitor
      );
      if (isCapacitorWebView) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          // fall through to user notice
        }
      }
      setAuthError(
        code === 'auth/popup-closed-by-user'
          ? 'Google sign-in window was closed before completing. Please try again.'
          : code === 'auth/unauthorized-domain'
            ? 'This domain is not yet authorized in Firebase Auth settings. Check Firebase Console.'
            : 'Google sign-in could not complete right now. Please try again or tap Login to preview.'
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
      handleEnterDemoMode();
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (
        (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') &&
        email.toLowerCase() === 'martin@flowworkspace.id'
      ) {
        handleEnterDemoMode();
      } else {
        setAuthError('Invalid email or password. Use Google Sign-In or leave empty to preview.');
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
      return `Password reset instructions sent to ${email}.`;
    } catch {
      return `If an account exists for ${email}, a recovery link will be sent shortly.`;
    }
  };

  const handleEnterDemoMode = () => {
    const demoProf = createDefaultDemoProfile();
    setIsDemoMode(true);
    setProfile(demoProf);
    setNeedsOnboarding(false);
    setDirectory(createSeedDirectory(DEMO_UID, demoProf));
    setContacts(createSeedContacts(DEMO_UID));
    setConnectedUids(createSeedConnectedUids());
    setContactRequests(createSeedContactRequests(DEMO_UID));
    setTasks(pruneExpiredTasks(createSeedTasks(DEMO_UID)));
    setNotesByTask(createSeedNotes());
    const seededChats = createSeedChats(DEMO_UID);
    setThreads(seededChats.threads);
    setMessagesByChat(seededChats.messagesByChat);
    navHistoryRef.current = ['schedule'];
    setActiveView('schedule');
  };

  const handleCompleteOnboarding = async (data: {
    name: string;
    division: string;
    company: string;
    phone: string;
  }) => {
    const uid = firebaseUser?.uid || DEMO_UID;
    const nowIso = new Date().toISOString();
    const newProfile: UserProfile = {
      uid,
      name: data.name,
      division: data.division,
      company: data.company,
      phone: data.phone,
      email: firebaseUser?.email || 'user@flowworkspace.id',
      jobTitle: 'Workspace Member',
      photoUrl: firebaseUser?.photoURL || AVATAR_MARTIN,
      onboardingCompleted: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (firebaseUser && !isDemoMode) {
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
          online: true,
          lastSeen: 'Online',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }
    } else {
      setDirectory(createSeedDirectory(uid, newProfile));
    }

    setProfile(newProfile);
    setNeedsOnboarding(false);
    navHistoryRef.current = ['schedule'];
    setActiveView('schedule');
  };

  const handleUpdateProfile = async (patch: Partial<UserProfile>) => {
    if (!profile) return;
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
              phone: updated.phone,
              email: updated.email,
            }
          : m
      )
    );

    if (firebaseUser && !isDemoMode) {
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
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${updated.uid}`);
      }
    }
  };

  const handleLogout = async () => {
    if (firebaseUser && !isDemoMode) {
      void updateDoc(doc(db, 'directory', firebaseUser.uid), {
        online: false,
        lastSeen: 'Offline',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await signOut(auth);
    }
    setIsDemoMode(false);
    setProfile(null);
    setNeedsOnboarding(false);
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

        if (firebaseUser && !isDemoMode) {
          try {
            await setDoc(doc(db, 'tasks', id), {
              ...newTask,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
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

        if (firebaseUser && !isDemoMode && !isSeedTaskId(taskId)) {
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

        if (firebaseUser && !isDemoMode && !isSeedTaskId(taskId)) {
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

    if (firebaseUser && !isDemoMode && !isSeedTaskId(payload.taskId)) {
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
    if (!profile) return '';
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

        if (firebaseUser && !isDemoMode) {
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
        } else {
          setThreads((prev) => [newThread, ...prev]);
          setMessagesByChat((prev) => ({ ...prev, [deterministicId]: [] }));
        }

        return deterministicId;
      },
      existingThreadIdFallback(threads, deterministicId, profile.uid, member.uid)
    );
  };

  const handleSendContactRequest = async (targetUid: string) => {
    if (!profile || targetUid === profile.uid || connectedUids.includes(targetUid)) return;
    const limitCheck = appRateLimiter.checkAndRecord(`req:${profile.uid}`, 10, 60_000);
    if (!limitCheck.allowed) return;

    const reqId = makeContactRequestId(profile.uid, targetUid);
    await runWithOpLock(
      `send_req:${reqId}`,
      async () => {
        if (firebaseUser && !isDemoMode) {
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
          return;
        }

        const alreadyPending = contactRequests.some(
          (r) => r.status === 'pending' && r.fromUid === profile.uid && r.toUid === targetUid
        );
        if (alreadyPending) return;
        const newReq: ContactRequest = {
          id: reqId,
          fromUid: profile.uid,
          toUid: targetUid,
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        setContactRequests((prev) => [
          newReq,
          ...prev.filter((r) => r.id !== reqId),
        ]);
      },
      undefined
    );
  };

  const handleRespondContactRequest = async (requestId: string, accept: boolean) => {
    if (!profile) return;

    await runWithOpLock(
      `respond_req:${requestId}`,
      async () => {
        const localReq = contactRequests.find((r) => r.id === requestId);
        let resolvedOtherUid = localReq
          ? localReq.fromUid === profile.uid
            ? localReq.toUid
            : localReq.fromUid
          : '';

        if (firebaseUser && !isDemoMode) {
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
        } else if (localReq) {
          setContactRequests((prev) =>
            prev.map((r) =>
              r.id === requestId ? { ...r, status: accept ? 'accepted' : 'declined' } : r
            )
          );
          if (accept && resolvedOtherUid) {
            setConnectedUids((prev) =>
              prev.includes(resolvedOtherUid) ? prev : [...prev, resolvedOtherUid]
            );
          }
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
    if (!profile) return '';
    const limitCheck = appRateLimiter.checkAndRecord(`comm:${profile.uid}`, 8, 60_000);
    if (!limitCheck.allowed) return '';

    const id = makeId('comm');
    const welcomeId = makeId('msg');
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

        if (firebaseUser && !isDemoMode) {
          try {
            const batch = writeBatch(db);
            batch.set(doc(db, 'chats', id), {
              ...newThread,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'chats', id, 'messages', welcomeId), {
              ...welcomeMessage,
              createdAt: serverTimestamp(),
            });
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `chats/${id}`);
          }
        } else {
          setThreads((prev) => [newThread, ...prev]);
          setMessagesByChat((prev) => ({
            ...prev,
            [id]: [welcomeMessage],
          }));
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
    const initialStatus = otherMember && !otherMember.online ? 'sent' : 'delivered';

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

    if (firebaseUser && !isDemoMode && !isSeedChatId(payload.chatId)) {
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
          unreadCount: (thread?.unreadCount ?? 0) + 1,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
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
        if (firebaseUser && !isDemoMode && !isSeedChatId(chatId)) {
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
        if (firebaseUser && !isDemoMode && !isSeedChatId(chatId)) {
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

    if (firebaseUser && !isDemoMode && !isSeedChatId(chatId) && thread) {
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
    if (!profile) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `member_action:${chatId}:${targetUid}`,
      async () => {
        if (firebaseUser && !isDemoMode && !isSeedChatId(chatId)) {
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
        }

        const result = applyCommunityMemberAction(thread, profile.uid, targetUid, action);
        if (!result.ok) return { ok: false, error: result.error };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === chatId
              ? { ...t, memberIds: result.nextMemberIds, adminIds: result.nextAdminIds }
              : t
          )
        );
        return { ok: true };
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleLeaveCommunity = async (chatId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!profile) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `leave:${chatId}`,
      async () => {
        if (firebaseUser && !isDemoMode && !isSeedChatId(chatId)) {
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
        }

        const result = applyLeaveCommunity(thread, profile.uid);
        if (!result.ok) return { ok: false, error: result.error };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === chatId
              ? {
                  ...t,
                  memberIds: result.nextMemberIds,
                  leftMemberIds: result.nextLeftMemberIds,
                  adminIds: result.nextAdminIds,
                }
              : t
          )
        );
        return { ok: true };
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleAddCommunityMember = async (
    chatId: string,
    targetUid: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!profile) return { ok: false, error: 'User session not found.' };
    const thread = threads.find((t) => t.id === chatId);
    if (!thread) return { ok: false, error: 'Community not found.' };

    return runWithOpLock(
      `add_member:${chatId}:${targetUid}`,
      async () => {
        if (firebaseUser && !isDemoMode && !isSeedChatId(chatId)) {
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
        }

        const result = applyAddCommunityMember(thread, profile.uid, targetUid);
        if (!result.ok) return { ok: false, error: result.error };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === chatId
              ? {
                  ...t,
                  memberIds: result.nextMemberIds,
                  leftMemberIds: result.nextLeftMemberIds,
                }
              : t
          )
        );
        return { ok: true };
      },
      { ok: false, error: 'Please wait for the previous update to finish.' }
    );
  };

  const handleMarkChatRead = useCallback(
    (chatId: string) => {
      const target = threads.find((t) => t.id === chatId);
      setThreads((prev) =>
        prev.map((t) => (t.id === chatId ? { ...t, unreadCount: 0 } : t))
      );
      if (
        firebaseUser &&
        !isDemoMode &&
        !isSeedChatId(chatId) &&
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
    [threads, firebaseUser, isDemoMode]
  );

  const unreadMessagesCount = useMemo(
    () =>
      threads
        .filter((t) => !t.archivedBy.includes(profile?.uid || ''))
        .reduce((acc, t) => acc + (t.unreadCount || 0), 0),
    [threads, profile?.uid]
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

  if (!profile && !needsOnboarding) {
    return (
      <AuthOnboarding
        mode="login"
        loading={authLoading}
        authError={authError}
        onGoogleLogin={handleGoogleLogin}
        onEmailLogin={handleEmailLogin}
        onForgotPassword={handleForgotPassword}
        onDemoEnter={handleEnterDemoMode}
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
        onDemoEnter={handleEnterDemoMode}
        onCompleteOnboarding={handleCompleteOnboarding}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F5F6FA] text-slate-900">
      <NavigationChrome
        activeView={activeView}
        unreadMessagesCount={unreadMessagesCount}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectView={navigateToView}
      />

      <div key={activeView} className="flex-1 min-w-0 flex flex-col animate-page-enter">
        {activeView === 'schedule' && (
          <ScheduleView
            profile={profile}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={tasks}
            directory={directory}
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
            onOpenNav={() => setMobileNavOpen(true)}
            onOpenProfile={() => navigateToView('profile')}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'activity' && (
          <ActivityView
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={tasks}
            notesByTask={notesByTask}
            directory={directory}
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
            directory={directory}
            onNavigateView={navigateToView}
            onOpenNav={() => setMobileNavOpen(true)}
            onOpenNewTask={() => navigateToView('schedule')}
            onOpenTaskDetail={(task) => setSelectedTaskDetailId(task.id)}
            onUpdateStatus={handleUpdateTaskStatus}
            onDeleteTask={handleDeleteTask}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'messages' && (
          <MessagesView
            currentUid={profile.uid}
            threads={threads}
            messagesByChat={messagesByChat}
            directory={directory}
            contacts={contacts}
            connectedUids={connectedUids}
            contactRequests={contactRequests}
            onOpenNav={() => setMobileNavOpen(true)}
            onNavigateView={navigateToView}
            onStartDirectChat={handleStartDirectChat}
            onSendContactRequest={handleSendContactRequest}
            onRespondContactRequest={handleRespondContactRequest}
            onCreateCommunity={handleCreateCommunity}
            onSendMessage={handleSendMessage}
            onToggleArchiveChat={handleToggleArchiveChat}
            onToggleMuteChat={handleToggleMuteChat}
            onDeleteChat={handleDeleteChat}
            onCommunityMemberAction={handleCommunityMemberAction}
            onLeaveCommunity={handleLeaveCommunity}
            onAddCommunityMember={handleAddCommunityMember}
            onMarkChatRead={handleMarkChatRead}
            onActiveChatChange={setActiveChatId}
            registerOverlayBackHandler={registerOverlayBackHandler}
          />
        )}

        {activeView === 'profile' && (
          <ProfileView
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            onLogout={handleLogout}
            onOpenNav={() => setMobileNavOpen(true)}
          />
        )}
      </div>

      {selectedTaskDetail && (
        <TaskDetailModal
          task={selectedTaskDetail}
          currentUid={profile.uid}
          currentUserName={profile.name}
          notes={notesByTask[selectedTaskDetail.id] || []}
          directory={directory}
          onClose={() => setSelectedTaskDetailId(null)}
          onUpdateStatus={handleUpdateTaskStatus}
          onDeleteTask={handleDeleteTask}
          onAddNote={handleAddTaskNote}
        />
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
