import type {
  AppView,
  ChatMessage,
  ChatThread,
  ContactRequest,
  DirectoryMember,
  TaskStatus,
  WorkspaceTask,
} from '../types/workspace';
import { sanitizeSafeExternalUrl } from './security.ts';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const DEFAULT_DIVISIONS = ['General', 'Operations', 'Product', 'Engineering', 'Design'];

export function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const RETENTION_DAYS = 60;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const FIELD_LIMITS = {
  NAME_MAX: 80,
  DIVISION_MAX: 80,
  COMPANY_MAX: 100,
  PHONE_MIN: 6,
  PHONE_MAX: 24,
  EMAIL_MAX: 160,
  TASK_TITLE_MAX: 120,
  TASK_CATEGORY_MAX: 60,
  TASK_DESC_MAX: 1000,
  NOTE_CONTENT_MAX: 600,
  CHAT_NAME_MAX: 100,
  CHAT_DESC_MAX: 400,
  MESSAGE_TEXT_MAX: 1500,
  MAX_TASK_MEMBERS: 20,
  MAX_TASK_ATTACHMENTS: 10,
  MAX_CHAT_MEMBERS: 50,
  MAX_CHAT_ADMINS: 20,
} as const;

export const PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  PHONE: /^[0-9+\-\s()]+$/,
  DATE: /^\d{4}-\d{2}-\d{2}$/,
  TIME: /^\d{2}:\d{2}$/,
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
} as const;

export function pushNavHistory(stack: AppView[], nextView: AppView, maxLen = 20): AppView[] {
  if (stack.length > 0 && stack[stack.length - 1] === nextView) {
    return stack;
  }
  const updated = [...stack, nextView];
  return updated.length > maxLen ? updated.slice(updated.length - maxLen) : updated;
}

export function popNavHistory(stack: AppView[]): { nextView: AppView; nextStack: AppView[] } {
  if (stack.length <= 1) {
    return { nextView: stack[0] || 'schedule', nextStack: [stack[0] || 'schedule'] };
  }
  const nextStack = stack.slice(0, -1);
  return { nextView: nextStack[nextStack.length - 1], nextStack };
}

export function computeExpiryIso(baseDate: Date = new Date()): string {
  return new Date(baseDate.getTime() + RETENTION_MS).toISOString();
}

export function isExpiredByRetention(isoDate: string, nowMs: number = Date.now()): boolean {
  const createdMs = Date.parse(isoDate);
  if (Number.isNaN(createdMs)) return false;
  return nowMs - createdMs > RETENTION_MS;
}

export function pruneExpiredTasks(tasks: WorkspaceTask[], nowMs: number = Date.now()): WorkspaceTask[] {
  return tasks.filter((task) => !isExpiredByRetention(task.createdAt, nowMs));
}

export function pruneExpiredMessages(messages: ChatMessage[], nowMs: number = Date.now()): ChatMessage[] {
  return messages.filter((msg) => !isExpiredByRetention(msg.createdAt, nowMs));
}

export function pruneExpiredThreads(threads: ChatThread[], nowMs: number = Date.now()): ChatThread[] {
  return threads.filter((thread) => !isExpiredByRetention(thread.lastMessageAt || thread.createdAt, nowMs));
}

export function canDeleteTask(task: WorkspaceTask, actorUid: string): boolean {
  return Boolean(actorUid) && task.creatorId === actorUid;
}

export function canManageCommunity(thread: ChatThread, actorUid: string): boolean {
  const left = thread.leftMemberIds || [];
  return thread.type === 'community' && thread.adminIds.includes(actorUid) && !left.includes(actorUid);
}

export function applyLeaveCommunity(
  thread: ChatThread,
  actorUid: string
): {
  ok: boolean;
  error?: string;
  nextMemberIds: string[];
  nextLeftMemberIds: string[];
  nextAdminIds: string[];
} {
  const currentLeft = thread.leftMemberIds || [];
  if (thread.type !== 'community') {
    return {
      ok: false,
      error: 'Only community groups support leaving.',
      nextMemberIds: thread.memberIds,
      nextLeftMemberIds: currentLeft,
      nextAdminIds: thread.adminIds,
    };
  }
  if (!thread.memberIds.includes(actorUid)) {
    return {
      ok: false,
      error: 'You are not a member of this community.',
      nextMemberIds: thread.memberIds,
      nextLeftMemberIds: currentLeft,
      nextAdminIds: thread.adminIds,
    };
  }
  if (currentLeft.includes(actorUid)) {
    return {
      ok: true,
      nextMemberIds: thread.memberIds,
      nextLeftMemberIds: currentLeft,
      nextAdminIds: thread.adminIds,
    };
  }

  const nextLeftMemberIds = Array.from(new Set([...currentLeft, actorUid]));
  const remainingAdmins = thread.adminIds.filter((id) => id !== actorUid);
  const activeMembers = thread.memberIds.filter((id) => !nextLeftMemberIds.includes(id));
  const nextAdminIds =
    remainingAdmins.length > 0
      ? remainingAdmins
      : activeMembers.length > 0
        ? [activeMembers[0]]
        : thread.adminIds;

  return {
    ok: true,
    nextMemberIds: thread.memberIds,
    nextLeftMemberIds,
    nextAdminIds,
  };
}

export function applyAddCommunityMember(
  thread: ChatThread,
  actorUid: string,
  targetUid: string
): {
  ok: boolean;
  error?: string;
  nextMemberIds: string[];
  nextLeftMemberIds: string[];
} {
  const currentLeft = thread.leftMemberIds || [];
  if (!canManageCommunity(thread, actorUid)) {
    return {
      ok: false,
      error: 'Only community admins can add members.',
      nextMemberIds: thread.memberIds,
      nextLeftMemberIds: currentLeft,
    };
  }
  if (!targetUid) {
    return {
      ok: false,
      error: 'Invalid member selected.',
      nextMemberIds: thread.memberIds,
      nextLeftMemberIds: currentLeft,
    };
  }

  const nextMemberIds = thread.memberIds.includes(targetUid)
    ? thread.memberIds
    : [...thread.memberIds, targetUid].slice(0, FIELD_LIMITS.MAX_CHAT_MEMBERS);
  const nextLeftMemberIds = currentLeft.filter((id) => id !== targetUid);
  return { ok: true, nextMemberIds, nextLeftMemberIds };
}

export function getContactConnectionStatus(
  currentUid: string,
  targetUid: string,
  connectedUids: string[],
  requests: ContactRequest[]
): 'connect' | 'incoming' | 'pending' | 'add' {
  if (connectedUids.includes(targetUid)) return 'connect';
  const incoming = requests.find(
    (r) => r.status === 'pending' && r.fromUid === targetUid && r.toUid === currentUid
  );
  if (incoming) return 'incoming';
  const outgoing = requests.find(
    (r) => r.status === 'pending' && r.fromUid === currentUid && r.toUid === targetUid
  );
  if (outgoing) return 'pending';
  return 'add';
}

export function applyCommunityMemberAction(
  thread: ChatThread,
  actorUid: string,
  targetUid: string,
  action: 'make_admin' | 'make_member' | 'kick'
): { ok: boolean; error?: string; nextMemberIds: string[]; nextAdminIds: string[] } {
  if (!canManageCommunity(thread, actorUid)) {
    return {
      ok: false,
      error: 'Only community admins can change member roles or remove members.',
      nextMemberIds: thread.memberIds,
      nextAdminIds: thread.adminIds,
    };
  }
  if (!thread.memberIds.includes(targetUid)) {
    return {
      ok: false,
      error: 'Member not found in this community.',
      nextMemberIds: thread.memberIds,
      nextAdminIds: thread.adminIds,
    };
  }
  if (targetUid === thread.creatorId && action !== 'make_admin') {
    return {
      ok: false,
      error: 'The community creator cannot be demoted or removed.',
      nextMemberIds: thread.memberIds,
      nextAdminIds: thread.adminIds,
    };
  }

  if (action === 'make_admin') {
    const nextAdminIds = thread.adminIds.includes(targetUid)
      ? thread.adminIds
      : [...thread.adminIds, targetUid].slice(0, FIELD_LIMITS.MAX_CHAT_ADMINS);
    return { ok: true, nextMemberIds: thread.memberIds, nextAdminIds };
  }

  if (action === 'make_member') {
    const nextAdminIds = thread.adminIds.filter((id) => id !== targetUid);
    if (nextAdminIds.length === 0) {
      return {
        ok: false,
        error: 'A community must have at least one admin.',
        nextMemberIds: thread.memberIds,
        nextAdminIds: thread.adminIds,
      };
    }
    return { ok: true, nextMemberIds: thread.memberIds, nextAdminIds };
  }

  // kick
  const nextMemberIds = thread.memberIds.filter((id) => id !== targetUid);
  const nextAdminIds = thread.adminIds.filter((id) => id !== targetUid);
  return { ok: true, nextMemberIds, nextAdminIds };
}

export function filterTasksByTab(
  tasks: WorkspaceTask[],
  filter: 'all' | 'open' | 'closed' | 'archived'
): WorkspaceTask[] {
  if (filter === 'all') return tasks;
  if (filter === 'open') return tasks.filter((t) => t.status === 'open');
  if (filter === 'closed') return tasks.filter((t) => t.status === 'done');
  return tasks.filter((t) => t.status === 'on_hold');
}

export function countTasksByTab(tasks: WorkspaceTask[]): {
  all: number;
  open: number;
  closed: number;
  archived: number;
} {
  let open = 0;
  let closed = 0;
  let archived = 0;
  for (const task of tasks) {
    if (task.status === 'open') open += 1;
    else if (task.status === 'done') closed += 1;
    else if (task.status === 'on_hold') archived += 1;
  }
  return { all: tasks.length, open, closed, archived };
}

export function toggleUserInList(list: string[], uid: string, maxLen = 50): string[] {
  if (list.includes(uid)) {
    return list.filter((id) => id !== uid);
  }
  return [...list, uid].slice(0, maxLen);
}

export function validateOnboardingForm(input: {
  name: string;
  division: string;
  company: string;
  phone: string;
}): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = input.name.trim();
  const division = input.division.trim();
  const company = input.company.trim();
  const phone = input.phone.trim();

  if (!name) errors.name = 'Full name is required.';
  else if (name.length > FIELD_LIMITS.NAME_MAX) {
    errors.name = `Name cannot exceed ${FIELD_LIMITS.NAME_MAX} characters.`;
  }

  if (!division) errors.division = 'Division is required.';
  else if (division.length > FIELD_LIMITS.DIVISION_MAX) {
    errors.division = `Division cannot exceed ${FIELD_LIMITS.DIVISION_MAX} characters.`;
  }

  if (company.length > FIELD_LIMITS.COMPANY_MAX) {
    errors.company = `Company cannot exceed ${FIELD_LIMITS.COMPANY_MAX} characters.`;
  }

  if (!phone) errors.phone = 'Phone number is required.';
  else if (phone.length < FIELD_LIMITS.PHONE_MIN || phone.length > FIELD_LIMITS.PHONE_MAX) {
    errors.phone = `Phone number must be ${FIELD_LIMITS.PHONE_MIN}–${FIELD_LIMITS.PHONE_MAX} characters.`;
  } else if (!PATTERNS.PHONE.test(phone)) {
    errors.phone = 'Phone number can only include digits, +, -, spaces, or parentheses.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateTaskForm(input: {
  title: string;
  category: string;
  division: string;
  date: string;
  startTime: string;
  endTime: string;
}): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!input.title.trim()) errors.title = 'Task title is required.';
  else if (input.title.trim().length > FIELD_LIMITS.TASK_TITLE_MAX) {
    errors.title = `Title cannot exceed ${FIELD_LIMITS.TASK_TITLE_MAX} characters.`;
  }
  if (!input.category.trim()) errors.category = 'Category is required.';
  else if (input.category.trim().length > 60) {
    errors.category = 'Category cannot exceed 60 characters.';
  }
  if (!input.division.trim()) errors.division = 'Division is required.';
  if (!PATTERNS.DATE.test(input.date)) errors.date = 'Invalid date.';
  if (!PATTERNS.TIME.test(input.startTime)) errors.startTime = 'Invalid start time.';
  if (!PATTERNS.TIME.test(input.endTime)) errors.endTime = 'Invalid end time.';
  return { valid: Object.keys(errors).length === 0, errors };
}

export function generateOtpCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function verifyOtpCode(expected: string, submitted: string): boolean {
  return expected.length === 6 && submitted.trim() === expected;
}

export function formatTimeDisplay(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr || '00'} ${suffix}`;
}

export function formatDurationSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function buildDateRangeStrip(
  anchorIsoDate: string,
  daysBefore = 14,
  daysAfter = 14
): Array<{
  iso: string;
  dayShort: string;
  dayNum: number;
  monthLabel: string;
}> {
  const [y, m, d] = anchorIsoDate.split('-').map(Number);
  const anchor = new Date(y, (m || 1) - 1, d || 1);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const items: Array<{ iso: string; dayShort: string; dayNum: number; monthLabel: string }> = [];
  for (let offset = -daysBefore; offset <= daysAfter; offset += 1) {
    const dt = new Date(anchor);
    dt.setDate(anchor.getDate() + offset);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    items.push({
      iso,
      dayShort: dayNames[dt.getDay()],
      dayNum: dt.getDate(),
      monthLabel: monthNames[dt.getMonth()],
    });
  }
  return items;
}

export function buildWeekStrip(anchorIsoDate: string): Array<{
  iso: string;
  dayShort: string;
  dayNum: number;
  monthLabel: string;
}> {
  return buildDateRangeStrip(anchorIsoDate, 1, 4);
}

export function buildMonthGrid(year: number, monthIndex: number): Array<{
  iso: string;
  dayNum: number;
  inCurrentMonth: boolean;
}> {
  const firstDay = new Date(year, monthIndex, 1);
  const startWeekday = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{ iso: string; dayNum: number; inCurrentMonth: boolean }> = [];

  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const dt = new Date(year, monthIndex - 1, prevMonthDays - i);
    cells.push({
      iso: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`,
      dayNum: dt.getDate(),
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(year, monthIndex, day);
    cells.push({
      iso: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`,
      dayNum: day,
      inCurrentMonth: true,
    });
  }

  while (cells.length % 7 !== 0) {
    const nextDay = cells.length - (startWeekday + daysInMonth) + 1;
    const dt = new Date(year, monthIndex + 1, nextDay);
    cells.push({
      iso: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`,
      dayNum: dt.getDate(),
      inCurrentMonth: false,
    });
  }

  return cells;
}

export function getStatusLabel(status: TaskStatus): string {
  if (status === 'done') return 'Done';
  if (status === 'on_hold') return 'On Hold';
  return 'Open';
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function normalizePairSegment(uid: string): string {
  return (uid || 'user').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 56);
}

/**
 * Generates an order-independent deterministic direct-chat document ID so concurrent
 * creations on different devices converge on a single Firestore thread.
 */
export function makeDirectChatId(uidA: string, uidB: string): string {
  const [first, second] = [normalizePairSegment(uidA), normalizePairSegment(uidB)].sort();
  return `dm_${first}_${second}`.slice(0, 128);
}

/**
 * Generates an order-independent deterministic contact-request document ID so two users
 * cannot create duplicate parallel requests across devices.
 */
export function makeContactRequestId(uidA: string, uidB: string): string {
  const [first, second] = [normalizePairSegment(uidA), normalizePairSegment(uidB)].sort();
  return `req_${first}_${second}`.slice(0, 128);
}

export function normalizeUrl(raw: string): string {
  return sanitizeSafeExternalUrl(raw);
}

export function generateDeterministicWaveform(seedText: string, bars = 28): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const values: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const normalized = (Math.abs(hash) % 75) + 25;
    values.push(normalized);
  }
  return values;
}

export function removeDivision(
  divisions: string[],
  target: string,
  currentSelected: string
): { nextDivisions: string[]; nextSelected: string } {
  if (divisions.length <= 1) {
    return { nextDivisions: divisions, nextSelected: currentSelected };
  }
  const nextDivisions = divisions.filter((d) => d !== target);
  if (nextDivisions.length === 0) {
    return { nextDivisions: divisions, nextSelected: currentSelected };
  }
  const nextSelected =
    currentSelected === target || !nextDivisions.includes(currentSelected)
      ? nextDivisions[0]
      : currentSelected;
  return { nextDivisions, nextSelected };
}

/**
 * Resolves the display name and avatar for a chat thread from the current user's perspective.
 * For direct chats, always resolves the *other* participant from the workspace directory
 * so the recipient never sees their own name/avatar when someone else initiated the thread.
 */
export function resolveThreadDisplay(
  thread: Pick<ChatThread, 'type' | 'name' | 'photoUrl' | 'memberIds'>,
  currentUid: string,
  memberMap: ReadonlyMap<string, Pick<DirectoryMember, 'uid' | 'name' | 'photoUrl'>>
): { name: string; photoUrl: string } {
  if (thread.type === 'direct') {
    const otherUid = thread.memberIds.find((id) => id !== currentUid);
    const peer = otherUid ? memberMap.get(otherUid) : undefined;
    if (peer) {
      return {
        name: peer.name || thread.name,
        photoUrl: peer.photoUrl ?? thread.photoUrl,
      };
    }
  }
  return {
    name: thread.name,
    photoUrl: thread.photoUrl,
  };
}

/**
 * Checks whether a directory member is visible to the current viewer.
 * Private accounts are completely hidden except to themselves and UIDs in allowedViewerIds.
 */
export function canViewDirectoryMember(
  member: Pick<DirectoryMember, 'uid' | 'visibility' | 'allowedViewerIds'>,
  viewerUid: string
): boolean {
  if (!member.uid || member.uid === viewerUid) return true;
  if (member.visibility !== 'private') return true;
  return Array.isArray(member.allowedViewerIds) && member.allowedViewerIds.includes(viewerUid);
}

/**
 * Checks whether a chat thread should be visible to the current viewer.
 * Direct chats with a private user who has not allowed the viewer are completely hidden.
 */
export function isThreadVisibleToUser(
  thread: Pick<ChatThread, 'type' | 'memberIds'>,
  viewerUid: string,
  memberMap: ReadonlyMap<string, Pick<DirectoryMember, 'uid' | 'visibility' | 'allowedViewerIds'>>
): boolean {
  if (thread.type !== 'direct') return true;
  const otherUid = thread.memberIds.find((id) => id !== viewerUid);
  if (!otherUid) return true;
  const peer = memberMap.get(otherUid);
  if (!peer) return true;
  return canViewDirectoryMember(peer, viewerUid);
}

const PRESENCE_STALE_MS = 3 * 60 * 1000;

export function isMemberOnline(
  member: Pick<DirectoryMember, 'online' | 'updatedAt'> | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!member || !member.online) return false;
  if (!member.updatedAt) return true;
  const updatedMs = new Date(member.updatedAt).getTime();
  if (Number.isNaN(updatedMs)) return true;
  return nowMs - updatedMs <= PRESENCE_STALE_MS;
}

export function formatLastSeenLabel(
  member: Pick<DirectoryMember, 'online' | 'updatedAt' | 'lastSeen'> | undefined,
  now: Date = new Date()
): string {
  if (!member) return 'Offline';
  if (isMemberOnline(member, now.getTime())) return 'Online';

  // Prefer ISO timestamp stored in lastSeen or updatedAt
  const raw = member.lastSeen && !Number.isNaN(Date.parse(member.lastSeen))
    ? member.lastSeen
    : member.updatedAt;
  const parsedMs = raw ? Date.parse(raw) : Number.NaN;
  if (Number.isNaN(parsedMs)) {
    return member.lastSeen && member.lastSeen !== 'Online' ? member.lastSeen : 'Offline';
  }

  const seenDate = new Date(parsedMs);
  const timeStr = seenDate.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfSeen = new Date(
    seenDate.getFullYear(),
    seenDate.getMonth(),
    seenDate.getDate()
  ).getTime();
  const dayDiff = Math.round((startOfToday - startOfSeen) / 86_400_000);

  if (dayDiff <= 0) {
    return `Last seen today at ${timeStr}`;
  }
  if (dayDiff === 1) {
    return `Last seen yesterday at ${timeStr}`;
  }
  if (seenDate.getFullYear() === now.getFullYear()) {
    const dateStr = seenDate.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
    return `Last seen ${dateStr} at ${timeStr}`;
  }
  const fullDateStr = seenDate.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `Last seen ${fullDateStr}`;
}

export function getUnreadCountForUser(
  thread: Pick<ChatThread, 'unreadCount' | 'lastMessageSenderId'>,
  currentUid: string
): number {
  if (!thread || !thread.unreadCount || thread.unreadCount <= 0) return 0;
  if (thread.lastMessageSenderId && thread.lastMessageSenderId === currentUid) return 0;
  return thread.unreadCount;
}

export const MESSAGE_EDIT_WINDOW_MS = 60_000;

export function canEditChatMessage(
  msg: Pick<ChatMessage, 'senderId' | 'kind' | 'createdAt'>,
  currentUid: string,
  nowMs: number = Date.now()
): boolean {
  if (msg.senderId !== currentUid || msg.kind !== 'text') return false;
  const createdMs = Date.parse(msg.createdAt);
  if (Number.isNaN(createdMs)) return false;
  const elapsed = nowMs - createdMs;
  return elapsed >= -5_000 && elapsed <= MESSAGE_EDIT_WINDOW_MS;
}

