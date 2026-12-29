import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatThread, ContactRequest, DirectoryMember, TaskNote, WorkspaceTask } from '../types/workspace';
import {
  buildUpcomingTaskReminders,
  classifyChatThreadNotification,
  classifyContactRequestNotification,
  classifyTaskNoteNotification,
  classifyTaskNotification,
  hashToNotificationId,
} from './notificationEngine.ts';

const DIRECTORY = new Map<string, DirectoryMember>([
  [
    'alice',
    {
      uid: 'alice',
      name: 'Alice Tan',
      division: 'Design',
      company: 'Eight Studio',
      jobTitle: 'Lead Designer',
      photoUrl: '',
      online: true,
      lastSeen: 'Online',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ],
  [
    'bob',
    {
      uid: 'bob',
      name: 'Bob Pratama',
      division: 'Engineering',
      company: 'Eight Studio',
      jobTitle: 'Engineer',
      photoUrl: '',
      online: true,
      lastSeen: 'Online',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ],
]);

function makeTask(overrides: Partial<WorkspaceTask> = {}): WorkspaceTask {
  return {
    id: 'task_1',
    title: 'Design Review',
    category: 'Meetings',
    description: '',
    division: 'Design',
    date: '2026-12-30',
    startTime: '10:00',
    endTime: '11:00',
    deadline: '',
    status: 'open',
    creatorId: 'alice',
    memberIds: ['alice', 'bob'],
    attachments: [],
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
    expiresAt: '2027-02-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('Flow Workspace Notification Engine', () => {
  it('generates deterministic positive 32-bit Android notification IDs', () => {
    const a = hashToNotificationId('task_1:start');
    const b = hashToNotificationId('task_1:start');
    const c = hashToNotificationId('task_2:start');
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.ok(a > 0 && a <= 2_000_000_000);
  });

  it('distinguishes new schedules from being added to an existing schedule', () => {
    const newTask = makeTask();
    const n1 = classifyTaskNotification(undefined, newTask, 'bob', DIRECTORY);
    assert.equal(n1?.kind, 'new_schedule');
    assert.match(n1?.body || '', /Alice Tan/);

    const addedLaterTask = makeTask({
      updatedAt: '2026-12-28T10:10:00.000Z',
    });
    const n2 = classifyTaskNotification(undefined, addedLaterTask, 'bob', DIRECTORY);
    assert.equal(n2?.kind, 'added_to_schedule');
    assert.equal(n2?.title, 'Added to Schedule');
  });

  it('emits task activity notifications on status change or teammate notes', () => {
    const prev = makeTask({ status: 'open' });
    const done = makeTask({ status: 'done', updatedAt: '2026-12-28T11:00:00.000Z' });
    const statusNotif = classifyTaskNotification(prev, done, 'bob', DIRECTORY);
    assert.equal(statusNotif?.kind, 'task_activity');
    assert.match(statusNotif?.body || '', /Done/);

    const note: TaskNote = {
      id: 'note_1',
      taskId: 'task_1',
      authorId: 'alice',
      authorName: 'Alice Tan',
      content: 'Uploaded final mockups.',
      proofType: 'photo',
      proofName: 'mockup.webp',
      createdAt: '2026-12-28T11:05:00.000Z',
    };
    const noteNotif = classifyTaskNoteNotification(done, note, 'bob');
    assert.equal(noteNotif?.kind, 'task_activity');
    assert.match(noteNotif?.body || '', /mockup\.webp/);
  });

  it('emits contact request notifications when added in Messages', () => {
    const req: ContactRequest = {
      id: 'req_alice_bob',
      fromUid: 'alice',
      toUid: 'bob',
      status: 'pending',
      createdAt: '2026-12-28T12:00:00.000Z',
    };
    const notif = classifyContactRequestNotification(undefined, req, 'bob', DIRECTORY);
    assert.equal(notif?.kind, 'contact_request');
    assert.equal(notif?.targetView, 'messages');
  });

  it('emits added-to-community and incoming message notifications while respecting mutes and open room', () => {
    const comm: ChatThread = {
      id: 'comm_1',
      type: 'community',
      name: 'Product Ops',
      description: '',
      photoUrl: '',
      creatorId: 'alice',
      memberIds: ['alice', 'bob'],
      leftMemberIds: [],
      adminIds: ['alice'],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 0,
      lastMessageText: 'Alice Tan created this community',
      lastMessageSenderId: 'alice',
      lastMessageStatus: 'read',
      lastMessageAt: '2026-12-28T12:00:00.000Z',
      createdAt: '2026-12-28T12:00:00.000Z',
      updatedAt: '2026-12-28T12:00:00.000Z',
      expiresAt: '2027-02-26T12:00:00.000Z',
    };
    const commAddNotif = classifyChatThreadNotification(undefined, comm, 'bob', DIRECTORY, null, false);
    assert.equal(commAddNotif?.kind, 'added_to_community');

    const withMsg: ChatThread = {
      ...comm,
      lastMessageText: 'Please check the sprint board',
      lastMessageAt: '2026-12-28T12:05:00.000Z',
    };
    const msgNotif = classifyChatThreadNotification(comm, withMsg, 'bob', DIRECTORY, null, false);
    assert.equal(msgNotif?.kind, 'incoming_message');
    assert.match(msgNotif?.body || '', /Alice Tan: Please check the sprint board/);
    assert.equal(msgNotif?.senderName, 'Alice Tan');
    assert.equal(msgNotif?.rawMessageText, 'Please check the sprint board');
    assert.equal(msgNotif?.isCommunity, true);

    // Suppressed when viewing the exact open chat in foreground
    const suppressedOpen = classifyChatThreadNotification(comm, withMsg, 'bob', DIRECTORY, 'comm_1', true);
    assert.equal(suppressedOpen, null);

    // Suppressed when muted
    const mutedNotif = classifyChatThreadNotification(
      comm,
      { ...withMsg, mutedBy: ['bob'] },
      'bob',
      DIRECTORY,
      null,
      false
    );
    assert.equal(mutedNotif, null);
  });

  it('schedules reminders for upcoming open tasks and deadlines only', () => {
    const now = new Date(2026, 11, 30, 9, 0, 0, 0).getTime();
    const reminders = buildUpcomingTaskReminders(
      [
        makeTask({
          id: 't_upcoming',
          date: '2026-12-30',
          startTime: '10:00',
          deadline: '2026-12-30T14:00',
          status: 'open',
        }),
        makeTask({
          id: 't_done',
          date: '2026-12-30',
          startTime: '11:00',
          status: 'done',
        }),
      ],
      now
    );

    assert.equal(reminders.length, 2);
    assert.equal(reminders[0].triggerAtMs, new Date(2026, 11, 30, 9, 45, 0, 0).getTime());
    assert.equal(reminders[1].triggerAtMs, new Date(2026, 11, 30, 13, 30, 0, 0).getTime());
  });
});
