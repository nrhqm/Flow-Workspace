export type AppView = 'schedule' | 'activity' | 'today' | 'messages' | 'profile';

export type TaskStatus = 'open' | 'on_hold' | 'done';

export type MessageKind = 'text' | 'file' | 'link' | 'image' | 'voice';

export type MessageReceiptStatus = 'sent' | 'delivered' | 'read';

export type AccountVisibility = 'public' | 'private';

export interface UserProfile {
  uid: string;
  name: string;
  division: string;
  company: string;
  phone: string;
  email: string;
  jobTitle: string;
  photoUrl: string;
  visibility?: AccountVisibility;
  allowedViewerIds?: string[];
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DirectoryMember {
  uid: string;
  name: string;
  division: string;
  company: string;
  jobTitle: string;
  photoUrl: string;
  visibility?: AccountVisibility;
  allowedViewerIds?: string[];
  online: boolean;
  lastSeen: string;
  phone?: string;
  email?: string;
  updatedAt: string;
}

export interface PersonalContact {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  jobTitle: string;
  division: string;
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  name: string;
  type: 'pdf' | 'excel' | 'link' | 'image';
  sizeLabel: string;
  url: string;
}

export interface WorkspaceTask {
  id: string;
  title: string;
  category: string;
  description: string;
  division: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  deadline: string; // e.g., "2026-06-11T17:00" or ""
  location?: string;
  status: TaskStatus;
  creatorId: string;
  memberIds: string[];
  attachments: TaskAttachment[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface TaskNote {
  id: string;
  taskId: string;
  authorId: string;
  authorName: string;
  content: string;
  proofType: 'none' | 'photo' | 'document';
  proofName?: string;
  proofUrl?: string;
  createdAt: string;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  originalMimeType?: string;
  originalWidth?: number;
  originalHeight?: number;
  sizeLabel: string;
  url: string;
  durationSec?: number;
  waveform?: number[];
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  text: string;
  kind: MessageKind;
  status: MessageReceiptStatus;
  readBy: string[];
  attachment?: ChatAttachment;
  editedAt?: string;
  createdAt: string;
  expiresAt: string;
}

export interface ContactRequest {
  id: string;
  fromUid: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface ChatThread {
  id: string;
  type: 'direct' | 'community';
  name: string;
  description: string;
  photoUrl: string;
  creatorId: string;
  memberIds: string[];
  leftMemberIds?: string[];
  adminIds: string[];
  archivedBy: string[];
  mutedBy: string[];
  unreadCount: number;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageStatus: MessageReceiptStatus;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface TaskDraftInput {
  date: string;
  startTime: string;
  endTime: string;
  category: string;
  title: string;
  description: string;
  attachments: TaskAttachment[];
}
