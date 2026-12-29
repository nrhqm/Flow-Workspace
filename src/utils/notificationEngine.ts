import type {
  AppView,
  ChatThread,
  ContactRequest,
  DirectoryMember,
  TaskNote,
  WorkspaceTask,
} from '../types/workspace';
import { getStatusLabel } from './workspaceLogic.ts';

export type WorkspaceNotificationKind =
  | 'new_schedule'
  | 'added_to_schedule'
  | 'contact_request'
  | 'contact_accepted'
  | 'added_to_community'
  | 'upcoming_task_reminder'
  | 'task_activity'
  | 'incoming_message';

export interface NotificationEventSpec {
  id: number;
  dedupKey: string;
  kind: WorkspaceNotificationKind;
  title: string;
  body: string;
  targetView: AppView;
  taskId?: string;
  taskDate?: string;
  chatId?: string;
  senderName?: string;
  rawMessageText?: string;
  isCommunity?: boolean;
}

export interface ScheduledReminderSpec {
  id: number;
  key: string;
  title: string;
  body: string;
  triggerAtMs: number;
  taskId: string;
  taskDate: string;
}

export function hashToNotificationId(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 0) % 2_000_000_000;
  return positive === 0 ? 1 : positive;
}

function getMemberName(directoryMap: Map<string, DirectoryMember>, uid: string, fallback: string): string {
  return directoryMap.get(uid)?.name || fallback;
}

function parseLocalDateTimeMs(dateStr: string, timeStr: string): number | null {
  const dateParts = dateStr.split('-').map(Number);
  const timeParts = timeStr.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [y, m, d] = dateParts;
  const [hh, mm] = timeParts;
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  const ms = dt.getTime();
  return Number.isNaN(ms) ? null : ms;
}

function parseIsoLocalInputMs(dateTimeStr: string): number | null {
  if (!dateTimeStr || !dateTimeStr.includes('T')) return null;
  const [datePart, timePart] = dateTimeStr.split('T');
  return parseLocalDateTimeMs(datePart, timePart);
}

export function classifyTaskNotification(
  prevTask: WorkspaceTask | undefined,
  nextTask: WorkspaceTask,
  currentUid: string,
  directoryMap: Map<string, DirectoryMember>
): NotificationEventSpec | null {
  if (!currentUid || !nextTask.memberIds.includes(currentUid)) return null;

  const creatorName = getMemberName(directoryMap, nextTask.creatorId, 'A teammate');

  if (!prevTask) {
    if (nextTask.creatorId === currentUid) return null;
    const createdMs = Date.parse(nextTask.createdAt);
    const updatedMs = Date.parse(nextTask.updatedAt);
    const isAddedAfterCreation =
      !Number.isNaN(createdMs) && !Number.isNaN(updatedMs) && updatedMs - createdMs > 15_000;

    if (isAddedAfterCreation) {
      const dedupKey = `added_to_schedule:${nextTask.id}:${currentUid}`;
      return {
        id: hashToNotificationId(dedupKey),
        dedupKey,
        kind: 'added_to_schedule',
        title: 'Added to Schedule',
        body: `${creatorName} added you to "${nextTask.title}" (${nextTask.date} ${nextTask.startTime})`,
        targetView: 'schedule',
        taskId: nextTask.id,
        taskDate: nextTask.date,
      };
    }

    const dedupKey = `new_schedule:${nextTask.id}`;
    return {
      id: hashToNotificationId(dedupKey),
      dedupKey,
      kind: 'new_schedule',
      title: `New Schedule · ${nextTask.division}`,
      body: `${creatorName} scheduled "${nextTask.title}" for ${nextTask.date} at ${nextTask.startTime}`,
      targetView: 'schedule',
      taskId: nextTask.id,
      taskDate: nextTask.date,
    };
  }

  // Activity update on existing task: status changed or new attachments added
  const statusChanged = prevTask.status !== nextTask.status;
  const attachmentAdded = nextTask.attachments.length > prevTask.attachments.length;
  if (statusChanged || attachmentAdded) {
    const detail = statusChanged
      ? `Status changed to ${getStatusLabel(nextTask.status)}`
      : 'New attachment added';
    const dedupKey = `task_activity:${nextTask.id}:${nextTask.updatedAt}:${nextTask.status}:${nextTask.attachments.length}`;
    return {
      id: hashToNotificationId(dedupKey),
      dedupKey,
      kind: 'task_activity',
      title: `Task Activity · ${nextTask.title}`,
      body: `${detail} (${nextTask.division})`,
      targetView: 'today',
      taskId: nextTask.id,
      taskDate: nextTask.date,
    };
  }

  return null;
}

export function classifyTaskNoteNotification(
  task: WorkspaceTask | undefined,
  note: TaskNote,
  currentUid: string
): NotificationEventSpec | null {
  if (!currentUid || note.authorId === currentUid) return null;
  const taskTitle = task?.title || 'Task Update';
  const proofSuffix =
    note.proofType !== 'none'
      ? ` (${note.proofName || (note.proofType === 'photo' ? 'Photo proof' : 'Document')})`
      : '';
  const dedupKey = `task_note:${note.taskId}:${note.id}`;
  return {
    id: hashToNotificationId(dedupKey),
    dedupKey,
    kind: 'task_activity',
    title: `Task Activity · ${taskTitle}`,
    body: `${note.authorName}${proofSuffix}: ${note.content}`,
    targetView: 'activity',
    taskId: note.taskId,
    taskDate: task?.date,
  };
}

export function classifyContactRequestNotification(
  prevReq: ContactRequest | undefined,
  nextReq: ContactRequest,
  currentUid: string,
  directoryMap: Map<string, DirectoryMember>
): NotificationEventSpec | null {
  if (!currentUid) return null;

  if (nextReq.toUid === currentUid && nextReq.status === 'pending') {
    if (!prevReq || prevReq.status !== 'pending') {
      const requesterName = getMemberName(directoryMap, nextReq.fromUid, 'Someone');
      const dedupKey = `contact_req:${nextReq.id}:${nextReq.createdAt}`;
      return {
        id: hashToNotificationId(dedupKey),
        dedupKey,
        kind: 'contact_request',
        title: 'New Contact Request',
        body: `${requesterName} added you in Messages and wants to connect.`,
        targetView: 'messages',
      };
    }
  }

  if (
    prevReq &&
    prevReq.status === 'pending' &&
    nextReq.status === 'accepted' &&
    nextReq.fromUid === currentUid
  ) {
    const accepterName = getMemberName(directoryMap, nextReq.toUid, 'Your teammate');
    const dedupKey = `contact_accepted:${nextReq.id}`;
    return {
      id: hashToNotificationId(dedupKey),
      dedupKey,
      kind: 'contact_accepted',
      title: 'Connection Accepted',
      body: `${accepterName} accepted your contact request in Messages.`,
      targetView: 'messages',
    };
  }

  return null;
}

export function classifyChatThreadNotification(
  prevThread: ChatThread | undefined,
  nextThread: ChatThread,
  currentUid: string,
  directoryMap: Map<string, DirectoryMember>,
  activeChatId: string | null,
  isAppActiveOnMessages: boolean
): NotificationEventSpec | null {
  if (!currentUid || !nextThread.memberIds.includes(currentUid)) return null;
  if (nextThread.mutedBy.includes(currentUid)) return null;

  const isCurrentlyLeft = (nextThread.leftMemberIds || []).includes(currentUid);
  if (isCurrentlyLeft) return null;

  const wasPreviouslyLeft = Boolean(prevThread?.leftMemberIds?.includes(currentUid));

  // 1. Added to community notification (new community joined or re-added by admin)
  if (
    nextThread.type === 'community' &&
    ((!prevThread && nextThread.creatorId !== currentUid) || (prevThread && wasPreviouslyLeft))
  ) {
    const creatorName = getMemberName(directoryMap, nextThread.creatorId, 'An admin');
    const dedupKey = `added_to_comm:${nextThread.id}:${wasPreviouslyLeft ? nextThread.updatedAt : 'init'}`;
    return {
      id: hashToNotificationId(dedupKey),
      dedupKey,
      kind: 'added_to_community',
      title: 'Added to Community',
      body: wasPreviouslyLeft
        ? `You were re-added to community "${nextThread.name}".`
        : `${creatorName} added you to community "${nextThread.name}".`,
      targetView: 'messages',
      chatId: nextThread.id,
    };
  }

  // 2. Incoming message notification (DM or Community)
  const senderId = nextThread.lastMessageSenderId;
  if (!senderId || senderId === currentUid) return null;

  const msgChanged =
    !prevThread ||
    prevThread.lastMessageAt !== nextThread.lastMessageAt ||
    prevThread.lastMessageText !== nextThread.lastMessageText;
  if (!msgChanged) return null;

  const text = (nextThread.lastMessageText || '').trim();
  if (
    !text ||
    text === 'Start a conversation...' ||
    text.endsWith('created this community')
  ) {
    return null;
  }

  if (isAppActiveOnMessages && activeChatId === nextThread.id) {
    return null;
  }

  const senderName = getMemberName(directoryMap, senderId, nextThread.name);
  const title =
    nextThread.type === 'community' ? nextThread.name : senderName;
  const body =
    nextThread.type === 'community' ? `${senderName}: ${text}` : text;
  const dedupKey = `incoming_msg:${nextThread.id}:${nextThread.lastMessageAt}:${senderId}:${text.slice(0, 48)}`;

  return {
    id: hashToNotificationId(dedupKey),
    dedupKey,
    kind: 'incoming_message',
    title,
    body,
    targetView: 'messages',
    chatId: nextThread.id,
    senderName,
    rawMessageText: text,
    isCommunity: nextThread.type === 'community',
  };
}

export function buildUpcomingTaskReminders(
  tasks: WorkspaceTask[],
  nowMs: number = Date.now()
): ScheduledReminderSpec[] {
  const maxHorizonMs = nowMs + 7 * 24 * 60 * 60 * 1000;
  const reminders: ScheduledReminderSpec[] = [];

  for (const task of tasks) {
    if (task.status !== 'open') continue;

    const startMs = parseLocalDateTimeMs(task.date, task.startTime);
    if (startMs !== null) {
      const remindAtStartMs = startMs - 15 * 60 * 1000;
      const effectiveTrigger =
        remindAtStartMs > nowMs + 5_000
          ? remindAtStartMs
          : startMs > nowMs + 60_000
            ? nowMs + 15_000
            : null;

      if (effectiveTrigger !== null && effectiveTrigger <= maxHorizonMs) {
        const key = `reminder:start:${task.id}:${task.date}:${task.startTime}`;
        reminders.push({
          id: hashToNotificationId(key),
          key,
          title: `Upcoming Schedule · ${task.startTime}`,
          body: `"${task.title}" (${task.division}) starts soon at ${task.startTime}.`,
          triggerAtMs: effectiveTrigger,
          taskId: task.id,
          taskDate: task.date,
        });
      }
    }

    if (task.deadline) {
      const deadlineMs = parseIsoLocalInputMs(task.deadline);
      if (deadlineMs !== null && deadlineMs !== startMs) {
        const remindAtDeadlineMs = deadlineMs - 30 * 60 * 1000;
        if (remindAtDeadlineMs > nowMs + 5_000 && remindAtDeadlineMs <= maxHorizonMs) {
          const deadlineTime = task.deadline.split('T')[1]?.slice(0, 5) || '';
          const key = `reminder:deadline:${task.id}:${task.deadline}`;
          reminders.push({
            id: hashToNotificationId(key),
            key,
            title: `Task Deadline Reminder · ${task.title}`,
            body: `Deadline for "${task.title}" is in 30 minutes (${deadlineTime}).`,
            triggerAtMs: remindAtDeadlineMs,
            taskId: task.id,
            taskDate: task.date,
          });
        }
      }
    }
  }

  reminders.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
  return reminders.slice(0, 45);
}
