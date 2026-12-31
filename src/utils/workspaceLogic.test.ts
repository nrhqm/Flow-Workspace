import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAddCommunityMember,
  applyCommunityMemberAction,
  applyLeaveCommunity,
  buildDateRangeStrip,
  canDeleteTask,
  countTasksByTab,
  filterTasksByTab,
  getContactConnectionStatus,
  isExpiredByRetention,
  popNavHistory,
  pruneExpiredMessages,
  pruneExpiredTasks,
  pushNavHistory,
  removeDivision,
  RETENTION_DAYS,
  validateOnboardingForm,
  verifyOtpCode,
} from './workspaceLogic.ts';
import type { ChatMessage, ChatThread, ContactRequest, WorkspaceTask } from '../types/workspace.ts';

function makeSampleTask(overrides: Partial<WorkspaceTask> = {}): WorkspaceTask {
  const now = new Date().toISOString();
  return {
    id: 'task_1',
    title: 'UI Strategy',
    category: 'Design meeting',
    description: 'Plan sprints',
    division: 'PFA MART',
    date: '2026-12-28',
    startTime: '08:00',
    endTime: '09:00',
    deadline: '2026-12-28T17:00',
    location: 'Meeting Room',
    status: 'open',
    creatorId: 'uid_creator',
    memberIds: ['uid_creator', 'uid_member'],
    attachments: [],
    createdAt: now,
    updatedAt: now,
    expiresAt: now,
    ...overrides,
  };
}

describe('Flow Workspace Pure Logic', () => {
  it('prunes tasks and messages older than 60 days', () => {
    const nowMs = Date.UTC(2026, 11, 28);
    const expiredIso = new Date(nowMs - (RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    const freshIso = new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString();

    assert.equal(isExpiredByRetention(expiredIso, nowMs), true);
    assert.equal(isExpiredByRetention(freshIso, nowMs), false);

    const tasks = [
      makeSampleTask({ id: 'old', createdAt: expiredIso }),
      makeSampleTask({ id: 'fresh', createdAt: freshIso }),
    ];
    assert.deepEqual(
      pruneExpiredTasks(tasks, nowMs).map((t) => t.id),
      ['fresh']
    );

    const messages: ChatMessage[] = [
      {
        id: 'm_old',
        chatId: 'c1',
        senderId: 'u1',
        senderName: 'A',
        text: 'old',
        kind: 'text',
        status: 'read',
        readBy: ['u1'],
        createdAt: expiredIso,
        expiresAt: expiredIso,
      },
      {
        id: 'm_fresh',
        chatId: 'c1',
        senderId: 'u1',
        senderName: 'A',
        text: 'fresh',
        kind: 'text',
        status: 'read',
        readBy: ['u1'],
        createdAt: freshIso,
        expiresAt: freshIso,
      },
    ];
    assert.deepEqual(
      pruneExpiredMessages(messages, nowMs).map((m) => m.id),
      ['m_fresh']
    );
  });

  it('allows only task creator to delete a task', () => {
    const task = makeSampleTask({ creatorId: 'uid_martin' });
    assert.equal(canDeleteTask(task, 'uid_martin'), true);
    assert.equal(canDeleteTask(task, 'uid_angel'), false);
    assert.equal(canDeleteTask(task, ''), false);
  });

  it('enforces community admin role checks and protects creator', () => {
    const thread: ChatThread = {
      id: 'comm_1',
      type: 'community',
      name: 'Operations Hub',
      description: 'Ops team',
      photoUrl: '',
      creatorId: 'uid_creator',
      memberIds: ['uid_creator', 'uid_angel', 'uid_zaire'],
      adminIds: ['uid_creator'],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 0,
      lastMessageText: '',
      lastMessageSenderId: 'uid_creator',
      lastMessageStatus: 'read',
      lastMessageAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      expiresAt: new Date().toISOString(),
    };

    const nonAdminAttempt = applyCommunityMemberAction(thread, 'uid_angel', 'uid_zaire', 'kick');
    assert.equal(nonAdminAttempt.ok, false);

    const promote = applyCommunityMemberAction(thread, 'uid_creator', 'uid_angel', 'make_admin');
    assert.equal(promote.ok, true);
    assert.deepEqual(promote.nextAdminIds, ['uid_creator', 'uid_angel']);

    const demoteCreator = applyCommunityMemberAction(
      { ...thread, adminIds: promote.nextAdminIds },
      'uid_angel',
      'uid_creator',
      'make_member'
    );
    assert.equal(demoteCreator.ok, false);

    const kick = applyCommunityMemberAction(thread, 'uid_creator', 'uid_zaire', 'kick');
    assert.equal(kick.ok, true);
    assert.deepEqual(kick.nextMemberIds, ['uid_creator', 'uid_angel']);
  });

  it('counts and filters Today Task tabs accurately', () => {
    const tasks = [
      makeSampleTask({ id: 't1', status: 'open' }),
      makeSampleTask({ id: 't2', status: 'done' }),
      makeSampleTask({ id: 't3', status: 'on_hold' }),
      makeSampleTask({ id: 't4', status: 'open' }),
    ];

    assert.deepEqual(countTasksByTab(tasks), { all: 4, open: 2, closed: 1, archived: 1 });
    assert.equal(filterTasksByTab(tasks, 'open').length, 2);
    assert.equal(filterTasksByTab(tasks, 'closed').length, 1);
    assert.equal(filterTasksByTab(tasks, 'archived').length, 1);
  });

  it('validates onboarding input and OTP verification', () => {
    const bad = validateOnboardingForm({ name: '', division: '', company: '', phone: 'abc' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.name);
    assert.ok(bad.errors.division);
    assert.ok(bad.errors.phone);

    const good = validateOnboardingForm({
      name: 'Martin Pratama',
      division: 'PFA MART',
      company: 'Flow Retail Group',
      phone: '+62 812-8890-1120',
    });
    assert.equal(good.valid, true);

    assert.equal(verifyOtpCode('482910', '482910'), true);
    assert.equal(verifyOtpCode('482910', '111111'), false);
  });

  it('manages navigation back-stack and scrollable date range strips', () => {
    let stack = pushNavHistory(['schedule'], 'activity');
    stack = pushNavHistory(stack, 'today');
    stack = pushNavHistory(stack, 'today'); // deduplicates consecutive identical view
    assert.deepEqual(stack, ['schedule', 'activity', 'today']);

    const pop1 = popNavHistory(stack);
    assert.equal(pop1.nextView, 'activity');
    assert.deepEqual(pop1.nextStack, ['schedule', 'activity']);

    const pop2 = popNavHistory(pop1.nextStack);
    assert.equal(pop2.nextView, 'schedule');
    assert.deepEqual(pop2.nextStack, ['schedule']);

    const popRoot = popNavHistory(pop2.nextStack);
    assert.equal(popRoot.nextView, 'schedule');

    const strip = buildDateRangeStrip('2026-12-28', 7, 7);
    assert.equal(strip.length, 15);
    assert.equal(strip[7].iso, '2026-12-28');
  });

  it('handles leaving community with Leave status, admin re-adding members, and contact requests', () => {
    const now = new Date().toISOString();
    const comm: ChatThread = {
      id: 'comm_ops',
      type: 'community',
      name: 'Operations Hub',
      description: 'Ops',
      photoUrl: '',
      creatorId: 'uid_creator',
      memberIds: ['uid_creator', 'uid_angel', 'uid_zaire'],
      leftMemberIds: [],
      adminIds: ['uid_creator'],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 0,
      lastMessageText: '',
      lastMessageSenderId: 'uid_creator',
      lastMessageStatus: 'read',
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
      expiresAt: now,
    };

    const leftRes = applyLeaveCommunity(comm, 'uid_angel');
    assert.equal(leftRes.ok, true);
    assert.equal(leftRes.nextMemberIds.includes('uid_angel'), true);
    assert.deepEqual(leftRes.nextLeftMemberIds, ['uid_angel']);

    const afterLeave: ChatThread = { ...comm, leftMemberIds: leftRes.nextLeftMemberIds };
    const nonAdminAdd = applyAddCommunityMember(afterLeave, 'uid_zaire', 'uid_nadia');
    assert.equal(nonAdminAdd.ok, false);

    const adminReAdd = applyAddCommunityMember(afterLeave, 'uid_creator', 'uid_angel');
    assert.equal(adminReAdd.ok, true);
    assert.deepEqual(adminReAdd.nextLeftMemberIds, []);

    const adminAddNew = applyAddCommunityMember(afterLeave, 'uid_creator', 'uid_nadia');
    assert.equal(adminAddNew.ok, true);
    assert.equal(adminAddNew.nextMemberIds.includes('uid_nadia'), true);

    const requests: ContactRequest[] = [
      { id: 'r1', fromUid: 'u_elena', toUid: 'u_me', status: 'pending', createdAt: now },
      { id: 'r2', fromUid: 'u_me', toUid: 'u_nadia', status: 'pending', createdAt: now },
    ];
    assert.equal(getContactConnectionStatus('u_me', 'u_angel', ['u_angel'], requests), 'connect');
    assert.equal(getContactConnectionStatus('u_me', 'u_elena', ['u_angel'], requests), 'incoming');
    assert.equal(getContactConnectionStatus('u_me', 'u_nadia', ['u_angel'], requests), 'pending');
    assert.equal(getContactConnectionStatus('u_me', 'u_other', ['u_angel'], requests), 'add');
  });

  it('removes divisions cleanly and falls back selected division when deleted', () => {
    const initial = ['PFA MART', 'FOOD COURT', 'Operations'];
    const r1 = removeDivision(initial, 'Operations', 'Operations');
    assert.deepEqual(r1.nextDivisions, ['PFA MART', 'FOOD COURT']);
    assert.equal(r1.nextSelected, 'PFA MART');

    const r2 = removeDivision(r1.nextDivisions, 'FOOD COURT', 'PFA MART');
    assert.deepEqual(r2.nextDivisions, ['PFA MART']);
    assert.equal(r2.nextSelected, 'PFA MART');

    // Last remaining division stays protected
    const r3 = removeDivision(r2.nextDivisions, 'PFA MART', 'PFA MART');
    assert.deepEqual(r3.nextDivisions, ['PFA MART']);
    assert.equal(r3.nextSelected, 'PFA MART');
  });

  it('produces order-independent deterministic chat/request IDs and rejects unsafe URLs', async () => {
    const { makeDirectChatId, makeContactRequestId, normalizeUrl, PATTERNS } = await import(
      './workspaceLogic.ts'
    );
    const dmAB = makeDirectChatId('uid_alice', 'uid_bob');
    const dmBA = makeDirectChatId('uid_bob', 'uid_alice');
    assert.equal(dmAB, dmBA);
    assert.match(dmAB, PATTERNS.ID);

    const reqAB = makeContactRequestId('uid_alice', 'uid_bob');
    const reqBA = makeContactRequestId('uid_bob', 'uid_alice');
    assert.equal(reqAB, reqBA);
    assert.match(reqAB, PATTERNS.ID);

    assert.equal(normalizeUrl('javascript:alert(1)'), '');
    assert.equal(normalizeUrl('data:text/html,<svg onload=alert(1)>'), '');
    assert.equal(normalizeUrl('myflowspace.pages.dev'), 'https://myflowspace.pages.dev/');
  });

  it('resolves direct chat peer name and avatar from recipient perspective', async () => {
    const { resolveThreadDisplay } = await import('./workspaceLogic.ts');
    const memberMap = new Map([
      ['uid_noor', { uid: 'uid_noor', name: 'Noor Haqim', photoUrl: 'https://img/noor.jpg' }],
      ['uid_aziz', { uid: 'uid_aziz', name: 'M.AZIZ', photoUrl: 'https://img/aziz.jpg' }],
    ]);

    // When M.AZIZ initiated the DM, thread.name was saved as Noor Haqim
    const dmThread = {
      type: 'direct' as const,
      name: 'Noor Haqim',
      photoUrl: 'https://img/noor.jpg',
      memberIds: ['uid_aziz', 'uid_noor'],
    };

    // Noor Haqim should see M.AZIZ, never their own name/photo
    assert.deepEqual(resolveThreadDisplay(dmThread, 'uid_noor', memberMap), {
      name: 'M.AZIZ',
      photoUrl: 'https://img/aziz.jpg',
    });

    // Community chats keep their own group name and photo
    const commThread = {
      type: 'community' as const,
      name: 'Tim Kreatif',
      photoUrl: 'https://img/group.jpg',
      memberIds: ['uid_aziz', 'uid_noor'],
    };
    assert.deepEqual(resolveThreadDisplay(commThread, 'uid_noor', memberMap), {
      name: 'Tim Kreatif',
      photoUrl: 'https://img/group.jpg',
    });
  });

  it('hides private accounts and their direct chat history from non-allowed viewers', async () => {
    const { canViewDirectoryMember, isThreadVisibleToUser } = await import('./workspaceLogic.ts');
    const privateMember = {
      uid: 'uid_private',
      visibility: 'private' as const,
      allowedViewerIds: ['uid_allowed'],
    };
    const publicMember = {
      uid: 'uid_public',
      visibility: 'public' as const,
      allowedViewerIds: [],
    };
    const memberMap = new Map<
      string,
      { uid: string; visibility: 'public' | 'private'; allowedViewerIds: string[] }
    >([
      ['uid_private', privateMember],
      ['uid_public', publicMember],
    ]);

    assert.equal(canViewDirectoryMember(privateMember, 'uid_private'), true);
    assert.equal(canViewDirectoryMember(privateMember, 'uid_allowed'), true);
    assert.equal(canViewDirectoryMember(privateMember, 'uid_stranger'), false);
    assert.equal(canViewDirectoryMember(publicMember, 'uid_stranger'), true);

    const dmWithPrivate = {
      type: 'direct' as const,
      memberIds: ['uid_private', 'uid_stranger'],
    };
    assert.equal(isThreadVisibleToUser(dmWithPrivate, 'uid_stranger', memberMap), false);
    assert.equal(
      isThreadVisibleToUser(
        { type: 'direct', memberIds: ['uid_private', 'uid_allowed'] },
        'uid_allowed',
        memberMap
      ),
      true
    );
    assert.equal(
      isThreadVisibleToUser(
        { type: 'community', memberIds: ['uid_private', 'uid_stranger'] },
        'uid_stranger',
        memberMap
      ),
      true
    );
  });

  it('formats dynamic last seen (today, yesterday, date), detects stale online, filters unread, and enforces 1-minute message edit window', async () => {
    const {
      formatLastSeenLabel,
      isMemberOnline,
      getUnreadCountForUser,
      canEditChatMessage,
    } = await import('./workspaceLogic.ts');

    const now = new Date('2026-12-31T10:00:00.000Z');
    // Online within 3 minutes -> Online
    assert.equal(
      isMemberOnline({ online: true, updatedAt: '2026-12-31T09:58:30.000Z' }, now.getTime()),
      true
    );
    // Stale online (> 3 minutes without heartbeat) -> offline
    assert.equal(
      isMemberOnline({ online: true, updatedAt: '2026-12-31T09:50:00.000Z' }, now.getTime()),
      false
    );

    const todayLabel = formatLastSeenLabel(
      { online: false, lastSeen: '2026-12-31T08:15:00.000Z', updatedAt: '2026-12-31T08:15:00.000Z' },
      now
    );
    assert.match(todayLabel, /^Last seen today at /);

    const yesterdayLabel = formatLastSeenLabel(
      { online: false, lastSeen: '2026-12-30T14:20:00.000Z', updatedAt: '2026-12-30T14:20:00.000Z' },
      now
    );
    assert.match(yesterdayLabel, /^Last seen yesterday at /);

    const olderLabel = formatLastSeenLabel(
      { online: false, lastSeen: '2026-12-25T11:00:00.000Z', updatedAt: '2026-12-25T11:00:00.000Z' },
      now
    );
    assert.match(olderLabel, /^Last seen 25 Dec at /);

    // Unread count is 0 for the sender of the last message
    assert.equal(
      getUnreadCountForUser({ unreadCount: 3, lastMessageSenderId: 'uid_me' }, 'uid_me'),
      0
    );
    assert.equal(
      getUnreadCountForUser({ unreadCount: 3, lastMessageSenderId: 'uid_peer' }, 'uid_me'),
      3
    );

    // 1-minute message edit window
    const msgNow = Date.now();
    assert.equal(
      canEditChatMessage(
        { senderId: 'uid_me', kind: 'text', createdAt: new Date(msgNow - 30_000).toISOString() },
        'uid_me',
        msgNow
      ),
      true
    );
    assert.equal(
      canEditChatMessage(
        { senderId: 'uid_me', kind: 'text', createdAt: new Date(msgNow - 65_000).toISOString() },
        'uid_me',
        msgNow
      ),
      false
    );
    assert.equal(
      canEditChatMessage(
        { senderId: 'uid_peer', kind: 'text', createdAt: new Date(msgNow - 10_000).toISOString() },
        'uid_me',
        msgNow
      ),
      false
    );
  });
});
