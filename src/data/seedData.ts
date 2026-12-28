import type {
  ChatMessage,
  ChatThread,
  ContactRequest,
  DirectoryMember,
  PersonalContact,
  TaskNote,
  UserProfile,
  WorkspaceTask,
} from '../types/workspace';
import { computeExpiryIso, generateDeterministicWaveform } from '../utils/workspaceLogic';

export const AVATAR_MARTIN = '/src/assets/images/avatar_martin_1798468818744.jpg';
export const AVATAR_ANGEL = '/src/assets/images/avatar_angel_1798468825225.jpg';
export const AVATAR_ZAIRE = '/src/assets/images/avatar_zaire_1798468819379.jpg';
export const AVATAR_JOCELYN = '/src/assets/images/avatar_jocelyn_1798468819281.jpg';

export function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function getOffsetIso(daysOffset: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

export const DEFAULT_DIVISIONS = ['PFA MART', 'FOOD COURT', 'Product Team', 'Engineering', 'Operations'];

export const SEED_TASK_IDS = new Set([
  'task_ui_strategy',
  'task_deploy_pwa',
  'task_client_review',
  'task_financial_plan',
  'task_wireframe_hold',
]);

export const SEED_CHAT_IDS = new Set([
  'chat_angel',
  'chat_kelas_malam',
  'chat_zaire',
  'chat_jocelyn',
]);

export function isSeedTaskId(id: string): boolean {
  return SEED_TASK_IDS.has(id);
}

export function isSeedChatId(id: string): boolean {
  return SEED_CHAT_IDS.has(id);
}

export function createSeedDirectory(currentUid: string, currentProfile?: UserProfile): DirectoryMember[] {
  const nowIso = new Date().toISOString();
  return [
    {
      uid: currentUid,
      name: currentProfile?.name || 'Martin Pratama',
      division: currentProfile?.division || 'PFA MART',
      company: currentProfile?.company || 'Flow Retail Group',
      jobTitle: currentProfile?.jobTitle || 'Product Operations Lead',
      photoUrl: currentProfile?.photoUrl || AVATAR_MARTIN,
      online: true,
      lastSeen: 'Online',
      phone: currentProfile?.phone || '+62 812-8890-1120',
      email: currentProfile?.email || 'martin@flowworkspace.id',
      updatedAt: nowIso,
    },
    {
      uid: 'member_angel',
      name: 'Angel Curtis',
      division: 'Product Team',
      company: 'Flow Retail Group',
      jobTitle: 'Senior UI/UX Designer',
      photoUrl: AVATAR_ANGEL,
      online: true,
      lastSeen: 'Online',
      phone: '+62 813-4421-9001',
      email: 'angel.curtis@flowworkspace.id',
      updatedAt: nowIso,
    },
    {
      uid: 'member_zaire',
      name: 'Zaire Dorwart',
      division: 'Engineering',
      company: 'Flow Retail Group',
      jobTitle: 'Lead Frontend Engineer',
      photoUrl: AVATAR_ZAIRE,
      online: true,
      lastSeen: 'Last seen today at 09:42',
      phone: '+62 811-7754-3302',
      email: 'zaire.dorwart@flowworkspace.id',
      updatedAt: nowIso,
    },
    {
      uid: 'member_jocelyn',
      name: 'Jocelyn Gouse',
      division: 'FOOD COURT',
      company: 'Flow Retail Group',
      jobTitle: 'Operations Coordinator',
      photoUrl: AVATAR_JOCELYN,
      online: false,
      lastSeen: 'Last seen yesterday at 21:15',
      phone: '+62 815-2209-6411',
      email: 'jocelyn.gouse@flowworkspace.id',
      updatedAt: nowIso,
    },
    {
      uid: 'member_elena',
      name: 'Elena Wijaya',
      division: 'Operations',
      company: 'Flow Retail Group',
      jobTitle: 'Operations Analyst',
      photoUrl: '',
      online: true,
      lastSeen: 'Online',
      phone: '+62 817-5501-4820',
      email: 'elena.wijaya@flowworkspace.id',
      updatedAt: nowIso,
    },
    {
      uid: 'member_nadia',
      name: 'Nadia Kusuma',
      division: 'PFA MART',
      company: 'Flow Retail Group',
      jobTitle: 'Store Merchandiser',
      photoUrl: '',
      online: false,
      lastSeen: 'Last seen today at 08:10',
      phone: '+62 819-6630-2194',
      email: 'nadia.kusuma@flowworkspace.id',
      updatedAt: nowIso,
    },
  ];
}

export function createSeedConnectedUids(): string[] {
  return ['member_angel', 'member_zaire', 'member_jocelyn'];
}

export function createSeedContactRequests(currentUid: string): ContactRequest[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'req_elena_connect',
      fromUid: 'member_elena',
      toUid: currentUid,
      status: 'pending',
      createdAt: nowIso,
    },
  ];
}

export function createSeedContacts(ownerId: string): PersonalContact[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'contact_angel',
      ownerId,
      name: 'Angel Curtis',
      phone: '+62 813-4421-9001',
      email: 'angel.curtis@flowworkspace.id',
      company: 'Flow Retail Group',
      jobTitle: 'Senior UI/UX Designer',
      division: 'Product Team',
      createdAt: nowIso,
    },
    {
      id: 'contact_zaire',
      ownerId,
      name: 'Zaire Dorwart',
      phone: '+62 811-7754-3302',
      email: 'zaire.dorwart@flowworkspace.id',
      company: 'Flow Retail Group',
      jobTitle: 'Lead Frontend Engineer',
      division: 'Engineering',
      createdAt: nowIso,
    },
    {
      id: 'contact_jocelyn',
      ownerId,
      name: 'Jocelyn Gouse',
      phone: '+62 815-2209-6411',
      email: 'jocelyn.gouse@flowworkspace.id',
      company: 'Flow Retail Group',
      jobTitle: 'Operations Coordinator',
      division: 'FOOD COURT',
      createdAt: nowIso,
    },
  ];
}

export function createSeedTasks(currentUid: string): WorkspaceTask[] {
  const today = getTodayIso();
  const tomorrow = getOffsetIso(1);
  const nowIso = new Date().toISOString();
  const expiresAt = computeExpiryIso();

  return [
    {
      id: 'task_ui_strategy',
      title: 'UI Strategy',
      category: 'Design meeting',
      description: 'Finalize the Schedule, Activity, and Today Task interface flow with the PFA MART division.',
      division: 'PFA MART',
      date: today,
      startTime: '08:00',
      endTime: '09:00',
      deadline: `${today}T17:00`,
      location: 'Meeting Room 3F',
      status: 'open',
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel', 'member_zaire'],
      attachments: [
        {
          id: 'att_ui_pdf',
          name: 'Flow-UI-Strategy-Q4.pdf',
          type: 'pdf',
          sizeLabel: '2.4MB',
          url: '#attachment-ui-strategy',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    },
    {
      id: 'task_deploy_pwa',
      title: 'Deploy PWA & Presentation 1h 30 min',
      category: 'Development',
      description: 'Present PWA rollout progress and offline sync readiness for Food Court terminals.',
      division: 'FOOD COURT',
      date: today,
      startTime: '09:00',
      endTime: '10:30',
      deadline: `${today}T15:00`,
      location: 'Main Landgasthof Winklstuberl',
      status: 'open',
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel', 'member_zaire', 'member_jocelyn'],
      attachments: [
        {
          id: 'att_pwa_link',
          name: 'staging.flowworkspace.id',
          type: 'link',
          sizeLabel: 'Web',
          url: 'https://flowworkspace.id',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    },
    {
      id: 'task_client_review',
      title: 'Client Review & Feedback',
      category: 'Crypto Wallet Redesign',
      description: 'Walk through the updated design deliverables and gather stakeholder feedback.',
      division: 'Product Team',
      date: today,
      startTime: '11:00',
      endTime: '12:00',
      deadline: `${today}T12:00`,
      location: 'Collaboration Studio B',
      status: 'done',
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel'],
      attachments: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    },
    {
      id: 'task_financial_plan',
      title: 'Financial plan',
      category: 'Company meeting',
      description: 'Review monthly operating budget and align quarterly division targets.',
      division: 'PFA MART',
      date: today,
      startTime: '12:00',
      endTime: '13:00',
      deadline: `${tomorrow}T16:00`,
      location: 'Business Center Main - Galeries Quarter',
      status: 'open',
      creatorId: 'member_jocelyn',
      memberIds: [currentUid, 'member_jocelyn', 'member_zaire'],
      attachments: [
        {
          id: 'att_fin_xls',
          name: 'Financial-Report-Q4.xlsx',
          type: 'excel',
          sizeLabel: '840KB',
          url: '#attachment-financial-plan',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    },
    {
      id: 'task_wireframe_hold',
      title: 'Create Wireframe',
      category: 'Website Redesign',
      description: 'Waiting for updated brand assets from marketing before proceeding.',
      division: 'Product Team',
      date: today,
      startTime: '13:00',
      endTime: '14:30',
      deadline: '',
      location: 'Remote Call',
      status: 'on_hold',
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel'],
      attachments: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    },
  ];
}

export function createSeedNotes(): Record<string, TaskNote[]> {
  const nowIso = new Date().toISOString();
  return {
    task_ui_strategy: [
      {
        id: 'note_1',
        taskId: 'task_ui_strategy',
        authorId: 'member_angel',
        authorName: 'Angel Curtis',
        content: 'Calendar components and weekly date strip are aligned with our cobalt brand palette.',
        proofType: 'photo',
        proofName: 'preview-schedule-screen.webp',
        proofUrl: AVATAR_ANGEL,
        createdAt: nowIso,
      },
    ],
    task_deploy_pwa: [
      {
        id: 'note_2',
        taskId: 'task_deploy_pwa',
        authorId: 'member_zaire',
        authorName: 'Zaire Dorwart',
        content: 'Staging build passed with zero errors, ready for the 09:00 presentation.',
        proofType: 'document',
        proofName: 'Release-Checklist-v2.pdf',
        proofUrl: '#proof-release-checklist',
        createdAt: nowIso,
      },
    ],
  };
}

export function createSeedChats(currentUid: string): {
  threads: ChatThread[];
  messagesByChat: Record<string, ChatMessage[]>;
} {
  const now = new Date();
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000).toISOString();
  const expiresAt = computeExpiryIso(now);

  const threads: ChatThread[] = [
    {
      id: 'chat_angel',
      type: 'direct',
      name: 'Angel Curtis',
      description: 'Direct conversation with Angel Curtis',
      photoUrl: AVATAR_ANGEL,
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel'],
      adminIds: [currentUid],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 2,
      lastMessageText: 'Please review the latest UI design PDF before our meeting.',
      lastMessageSenderId: 'member_angel',
      lastMessageStatus: 'delivered',
      lastMessageAt: minsAgo(6),
      createdAt: minsAgo(180),
      updatedAt: minsAgo(6),
      expiresAt,
    },
    {
      id: 'chat_kelas_malam',
      type: 'community',
      name: 'Operations Hub',
      description: 'Cross-division coordination community for PFA MART & Food Court operations.',
      photoUrl: AVATAR_JOCELYN,
      creatorId: currentUid,
      memberIds: [currentUid, 'member_angel', 'member_zaire', 'member_jocelyn'],
      adminIds: [currentUid, 'member_jocelyn'],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 3,
      lastMessageText: 'Zaire: Shared a voice note with the evening shift recap.',
      lastMessageSenderId: 'member_zaire',
      lastMessageStatus: 'read',
      lastMessageAt: minsAgo(14),
      createdAt: minsAgo(600),
      updatedAt: minsAgo(14),
      expiresAt,
    },
    {
      id: 'chat_zaire',
      type: 'direct',
      name: 'Zaire Dorwart',
      description: 'Direct conversation with Zaire Dorwart',
      photoUrl: AVATAR_ZAIRE,
      creatorId: currentUid,
      memberIds: [currentUid, 'member_zaire'],
      adminIds: [currentUid],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 0,
      lastMessageText: 'All set, the staging link is live and ready to test.',
      lastMessageSenderId: currentUid,
      lastMessageStatus: 'read',
      lastMessageAt: minsAgo(42),
      createdAt: minsAgo(320),
      updatedAt: minsAgo(42),
      expiresAt,
    },
    {
      id: 'chat_jocelyn',
      type: 'direct',
      name: 'Jocelyn Gouse',
      description: 'Direct conversation with Jocelyn Gouse',
      photoUrl: AVATAR_JOCELYN,
      creatorId: currentUid,
      memberIds: [currentUid, 'member_jocelyn'],
      adminIds: [currentUid],
      archivedBy: [],
      mutedBy: [],
      unreadCount: 0,
      lastMessageText: 'Food Court inventory report has been uploaded.',
      lastMessageSenderId: currentUid,
      lastMessageStatus: 'sent',
      lastMessageAt: minsAgo(95),
      createdAt: minsAgo(420),
      updatedAt: minsAgo(95),
      expiresAt,
    },
  ];

  const messagesByChat: Record<string, ChatMessage[]> = {
    chat_angel: [
      {
        id: 'msg_a1',
        chatId: 'chat_angel',
        senderId: 'member_angel',
        senderName: 'Angel Curtis',
        text: 'Hi! Here is the latest UI specification document for our 08:00 session.',
        kind: 'file',
        status: 'read',
        readBy: [currentUid, 'member_angel'],
        attachment: {
          name: 'CV-attachment032.pdf',
          mimeType: 'application/pdf',
          sizeLabel: '32.4MB',
          url: '#download-cv-attachment032',
        },
        createdAt: minsAgo(25),
        expiresAt,
      },
      {
        id: 'msg_a2',
        chatId: 'chat_angel',
        senderId: currentUid,
        senderName: 'Martin Pratama',
        text: 'Got it, here is the staging link so we can review it together.',
        kind: 'link',
        status: 'read',
        readBy: [currentUid, 'member_angel'],
        attachment: {
          name: 'CV-untitled-attachment.com',
          mimeType: 'text/uri-list',
          sizeLabel: 'Web',
          url: 'https://flowworkspace.id',
        },
        createdAt: minsAgo(18),
        expiresAt,
      },
      {
        id: 'msg_a3',
        chatId: 'chat_angel',
        senderId: 'member_angel',
        senderName: 'Angel Curtis',
        text: 'Please review the latest UI design PDF before our meeting.',
        kind: 'image',
        status: 'delivered',
        readBy: ['member_angel'],
        attachment: {
          name: 'untitledmedia-attachment.jpeg',
          mimeType: 'image/webp',
          originalMimeType: 'image/jpeg',
          originalWidth: 1024,
          originalHeight: 1024,
          sizeLabel: '324KB',
          url: AVATAR_ANGEL,
        },
        createdAt: minsAgo(6),
        expiresAt,
      },
    ],
    chat_kelas_malam: [
      {
        id: 'msg_km1',
        chatId: 'chat_kelas_malam',
        senderId: 'member_jocelyn',
        senderName: 'Jocelyn Gouse',
        text: 'Good morning team! Remember to attach work proof in Today’s Task once completed.',
        kind: 'text',
        status: 'read',
        readBy: [currentUid, 'member_jocelyn', 'member_zaire'],
        createdAt: minsAgo(48),
        expiresAt,
      },
      {
        id: 'msg_km2',
        chatId: 'chat_kelas_malam',
        senderId: 'member_zaire',
        senderName: 'Zaire Dorwart',
        text: 'Shared a voice note with the evening shift recap.',
        kind: 'voice',
        status: 'read',
        readBy: [currentUid, 'member_zaire'],
        attachment: {
          name: 'voice-note-shift.webm',
          mimeType: 'audio/webm',
          sizeLabel: '180KB',
          url: '',
          durationSec: 83,
          waveform: generateDeterministicWaveform('ops-hub-vn-1', 28),
        },
        createdAt: minsAgo(14),
        expiresAt,
      },
    ],
    chat_zaire: [
      {
        id: 'msg_z1',
        chatId: 'chat_zaire',
        senderId: currentUid,
        senderName: 'Martin Pratama',
        text: 'All set, the staging link is live and ready to test.',
        kind: 'text',
        status: 'read',
        readBy: [currentUid, 'member_zaire'],
        createdAt: minsAgo(42),
        expiresAt,
      },
    ],
    chat_jocelyn: [
      {
        id: 'msg_j1',
        chatId: 'chat_jocelyn',
        senderId: currentUid,
        senderName: 'Martin Pratama',
        text: 'Food Court inventory report has been uploaded.',
        kind: 'text',
        status: 'sent',
        readBy: [currentUid],
        createdAt: minsAgo(95),
        expiresAt,
      },
    ],
  };

  return { threads, messagesByChat };
}
