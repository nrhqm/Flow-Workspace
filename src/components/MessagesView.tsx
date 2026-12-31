import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Home,
  Menu,
  MessageSquarePlus,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppView,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  ContactRequest,
  DirectoryMember,
  MessageKind,
  PersonalContact,
} from '../types/workspace';
import { convertImageFileToWebp } from '../utils/mediaUtils';
import { validateAndSanitizeUpload } from '../utils/security';
import { getContactConnectionStatus, getUnreadCountForUser, resolveThreadDisplay } from '../utils/workspaceLogic';
import { Avatar } from './Avatar';
import { ChatRoomPanel } from './ChatRoomPanel';
import { ModalPortal } from './ModalPortal';

interface MessagesViewProps {
  currentUid: string;
  threads: ChatThread[];
  messagesByChat: Record<string, ChatMessage[]>;
  directory: DirectoryMember[];
  contacts: PersonalContact[];
  connectedUids: string[];
  contactRequests: ContactRequest[];
  onOpenNav: () => void;
  onNavigateView: (view: AppView) => void;
  onStartDirectChat: (member: DirectoryMember) => Promise<string>;
  onSendContactRequest: (targetUid: string) => Promise<void>;
  onRespondContactRequest: (requestId: string, accept: boolean) => Promise<void>;
  onCreateCommunity: (payload: {
    name: string;
    description: string;
    photoUrl: string;
    memberIds: string[];
  }) => Promise<string>;
  onSendMessage: (payload: {
    chatId: string;
    text: string;
    kind: MessageKind;
    attachment?: ChatAttachment;
  }) => Promise<void>;
  onEditMessage?: (
    chatId: string,
    messageId: string,
    nextText: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleArchiveChat: (chatId: string) => Promise<void>;
  onToggleMuteChat: (chatId: string) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onCommunityMemberAction: (
    chatId: string,
    targetUid: string,
    action: 'make_admin' | 'make_member' | 'kick'
  ) => Promise<{ ok: boolean; error?: string }>;
  onLeaveCommunity: (chatId: string) => Promise<{ ok: boolean; error?: string }>;
  onAddCommunityMember: (chatId: string, targetUid: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateCommunityDescription?: (
    chatId: string,
    description: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onMarkChatRead: (chatId: string) => void;
  onActiveChatChange?: (chatId: string | null) => void;
  externalSelectChatId?: string | null;
  onExternalChatHandled?: () => void;
  registerOverlayBackHandler?: (handler: (() => boolean) | null) => void;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  currentUid,
  threads,
  messagesByChat,
  directory,
  contacts,
  connectedUids,
  contactRequests,
  onOpenNav,
  onNavigateView,
  onStartDirectChat,
  onSendContactRequest,
  onRespondContactRequest,
  onCreateCommunity,
  onSendMessage,
  onEditMessage,
  onToggleArchiveChat,
  onToggleMuteChat,
  onDeleteChat,
  onCommunityMemberAction,
  onLeaveCommunity,
  onAddCommunityMember,
  onUpdateCommunityDescription,
  onMarkChatRead,
  onActiveChatChange,
  externalSelectChatId,
  onExternalChatHandled,
  registerOverlayBackHandler,
}) => {
  const [selectedChatId, setSelectedChatId] = useState<string | null>(threads[0]?.id || null);
  const [mobileShowRoom, setMobileShowRoom] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [requestsModalOpen, setRequestsModalOpen] = useState(false);

  // Chat card long-press & swipe left -> archive
  const [cardMenuThread, setCardMenuThread] = useState<ChatThread | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const didLongPressRef = useRef(false);
  const swipeStartX = useRef<number | null>(null);

  // + New Chat Sheet (New Chat, Find/Add Contact, New Community)
  const [sheetMode, setSheetMode] = useState<
    'closed' | 'menu' | 'new_chat' | 'new_contact' | 'community_members' | 'community_details'
  >('closed');

  const roomBackHandlerRef = useRef<(() => boolean) | null>(null);

  // Find Contacts directory search query
  const [contactSearchQuery, setContactSearchQuery] = useState('');

  // New Community wizard
  const [selectedCommunityMemberIds, setSelectedCommunityMemberIds] = useState<string[]>([]);
  const [commName, setCommName] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [commPhoto, setCommPhoto] = useState('');
  const [commPhotoNotice, setCommPhotoNotice] = useState('');

  // Register Android back button handler for sheets, archived view, and mobile chat room
  useEffect(() => {
    if (!registerOverlayBackHandler) return;
    registerOverlayBackHandler(() => {
      if (cardMenuThread) {
        setCardMenuThread(null);
        return true;
      }
      if (sheetMode !== 'closed') {
        if (sheetMode === 'community_details') {
          setSheetMode('community_members');
        } else {
          setSheetMode('closed');
        }
        return true;
      }
      if (requestsModalOpen) {
        setRequestsModalOpen(false);
        return true;
      }
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      if (roomBackHandlerRef.current && roomBackHandlerRef.current()) {
        return true;
      }
      if (mobileShowRoom) {
        setMobileShowRoom(false);
        return true;
      }
      if (showArchived) {
        setShowArchived(false);
        return true;
      }
      return false;
    });
    return () => registerOverlayBackHandler(null);
  }, [cardMenuThread, sheetMode, requestsModalOpen, moreMenuOpen, mobileShowRoom, showArchived, registerOverlayBackHandler]);

  const memberMap = useMemo(() => new Map(directory.map((m) => [m.uid, m])), [directory]);

  const otherDirectoryMembers = useMemo(
    () => directory.filter((m) => m.uid !== currentUid),
    [directory, currentUid]
  );

  const connectedMembers = useMemo(
    () => otherDirectoryMembers.filter((m) => connectedUids.includes(m.uid)),
    [otherDirectoryMembers, connectedUids]
  );

  const incomingRequests = useMemo(
    () => contactRequests.filter((r) => r.status === 'pending' && r.toUid === currentUid),
    [contactRequests, currentUid]
  );

  const filteredDirectoryForAdd = useMemo(() => {
    const q = contactSearchQuery.trim().toLowerCase();
    return otherDirectoryMembers.filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q) ||
        m.company.toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q)
      );
    });
  }, [otherDirectoryMembers, contactSearchQuery]);

  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads
      .filter((t) => {
        const isArch = t.archivedBy.includes(currentUid);
        if (showArchived ? !isArch : isArch) return false;
        if (!q) return true;
        const display = resolveThreadDisplay(t, currentUid, memberMap);
        return (
          display.name.toLowerCase().includes(q) || t.lastMessageText.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }, [threads, currentUid, showArchived, searchQuery]);

  const archivedCount = useMemo(
    () => threads.filter((t) => t.archivedBy.includes(currentUid)).length,
    [threads, currentUid]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedChatId) || visibleThreads[0] || null,
    [threads, selectedChatId, visibleThreads]
  );

  useEffect(() => {
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
    const isRoomOpen = Boolean((mobileShowRoom || isDesktop) && activeThread);
    if (isRoomOpen && activeThread && getUnreadCountForUser(activeThread, currentUid) > 0) {
      onMarkChatRead(activeThread.id);
    }
    if (!onActiveChatChange) return;
    onActiveChatChange(isRoomOpen && activeThread ? activeThread.id : null);
    return () => onActiveChatChange(null);
  }, [mobileShowRoom, activeThread, currentUid, onMarkChatRead, onActiveChatChange]);

  useEffect(() => {
    if (!externalSelectChatId) return;
    const exists = threads.some((t) => t.id === externalSelectChatId);
    if (exists) {
      setSelectedChatId(externalSelectChatId);
      setMobileShowRoom(true);
      onMarkChatRead(externalSelectChatId);
      onExternalChatHandled?.();
    }
  }, [externalSelectChatId, threads, onMarkChatRead, onExternalChatHandled]);

  const openThread = (chatId: string) => {
    setSelectedChatId(chatId);
    setMobileShowRoom(true);
    onMarkChatRead(chatId);
  };

  const handleOpenQuickChat = async (member: DirectoryMember) => {
    const id = await onStartDirectChat(member);
    if (id) openThread(id);
    setSheetMode('closed');
  };

  const handleUploadCommPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCommPhotoNotice('');
    try {
      const guard = await validateAndSanitizeUpload(file, 'image');
      if (!guard.ok) {
        setCommPhotoNotice(guard.error || 'Only JPG, PNG, or WebP images are permitted.');
        return;
      }
      const converted = await convertImageFileToWebp(file);
      setCommPhoto(converted.webpDataUrl);
    } catch {
      setCommPhotoNotice('Could not process this image file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleFinishCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commName.trim()) return;
    const newId = await onCreateCommunity({
      name: commName.trim(),
      description: commDesc.trim(),
      photoUrl: commPhoto,
      memberIds: [currentUid, ...selectedCommunityMemberIds],
    });
    setCommName('');
    setCommDesc('');
    setCommPhoto('');
    setSelectedCommunityMemberIds([]);
    setSheetMode('closed');
    openThread(newId);
  };

  const renderPreviewReceipt = (thread: ChatThread) => {
    if (thread.lastMessageSenderId !== currentUid) return null;
    if (thread.lastMessageStatus === 'sent') {
      return <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    }
    if (thread.lastMessageStatus === 'delivered') {
      return <CheckCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    }
    return <CheckCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />;
  };

  return (
    <div className="flex-1 h-[100dvh] min-h-0 flex bg-[#F5F6FA] overflow-hidden">
      {/* LEFT COLUMN: Messages / Chats List */}
      <section
        className={`${
          mobileShowRoom ? 'hidden md:flex' : 'flex'
        } w-full md:w-[360px] lg:w-[390px] bg-white border-r border-slate-200/80 flex-col h-full min-h-0 shrink-0 relative`}
      >
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={onOpenNav}
                className="lg:hidden min-h-[42px] min-w-[42px] -ml-2 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                {showArchived ? 'Archived' : 'Messages'}
              </h1>
            </div>

            <button
              type="button"
              aria-label="Search chats"
              onClick={() => setSearchOpen((v) => !v)}
              className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
            >
              <Search className="w-5 h-5" />
            </button>
          </div>

          {searchOpen && (
            <div className="mb-3 animate-slide-down">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contacts or messages..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#435DF9]"
              />
            </div>
          )}

          {/* Quick-Contact Stories Row (Connected contacts) */}
          {!showArchived && (
            <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar py-1">
              <button
                type="button"
                aria-label="Start new chat"
                onClick={() => setSheetMode('menu')}
                className="flex flex-col items-center gap-1 shrink-0"
              >
                <span className="w-12 h-12 rounded-full border-2 border-dashed border-slate-300 hover:border-[#435DF9] text-slate-500 hover:text-[#435DF9] flex items-center justify-center transition-colors">
                  <Plus className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-medium text-slate-500">New</span>
              </button>

              {connectedMembers.map((member) => (
                <button
                  key={member.uid}
                  type="button"
                  onClick={() => handleOpenQuickChat(member)}
                  className="flex flex-col items-center gap-1 shrink-0 max-w-[56px]"
                >
                  <Avatar src={member.photoUrl} name={member.name} size="lg" />
                  <span className="text-[11px] font-medium text-slate-700 truncate w-full text-center">
                    {member.name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chats List */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 pb-24 space-y-2">
          <div className="px-2 pb-1 flex items-center justify-between relative">
            <span className="text-xs font-bold text-slate-700">
              {showArchived ? 'Archived Chats' : 'Chats'}
            </span>

            {showArchived ? (
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className="text-xs font-semibold text-[#435DF9]"
              >
                Back to Chats
              </button>
            ) : (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Chats options and connection requests menu"
                  aria-expanded={moreMenuOpen}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  className="relative w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  {incomingRequests.length > 0 && (
                    <span
                      aria-label={`${incomingRequests.length} incoming connection requests`}
                      className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#435DF9] text-white text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white"
                    >
                      {incomingRequests.length > 9 ? '9+' : incomingRequests.length}
                    </span>
                  )}
                </button>
                {moreMenuOpen && (
                  <div className="absolute right-0 top-9 w-56 bg-white rounded-2xl border border-slate-200 shadow-lg py-1.5 z-30 animate-slide-down">
                    <button
                      type="button"
                      onClick={() => {
                        setRequestsModalOpen(true);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <UserPlus className="w-4 h-4 text-[#435DF9] shrink-0" />
                        <span className="truncate">Connection Requests</span>
                      </span>
                      {incomingRequests.length > 0 ? (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#435DF9] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                          {incomingRequests.length}
                        </span>
                      ) : (
                        <span className="tabular-nums text-slate-400 shrink-0">0</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowArchived(true);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Archive className="w-4 h-4 text-[#435DF9]" />
                        <span>Archived</span>
                      </span>
                      <span className="tabular-nums text-slate-400">{archivedCount}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {visibleThreads.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-slate-600">
                {showArchived ? 'No archived chats' : 'No conversations yet'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {showArchived
                  ? 'Swipe left on a conversation to move it to archive.'
                  : 'Tap + New Chat to start a conversation or create a community.'}
              </p>
            </div>
          ) : (
            visibleThreads.map((thread) => {
              const isSelected = activeThread?.id === thread.id;
              const isMuted = thread.mutedBy.includes(currentUid);
              const unreadForMe = getUnreadCountForUser(thread, currentUid);
              const display = resolveThreadDisplay(thread, currentUid, memberMap);
              const timeStr = new Date(thread.lastMessageAt).toLocaleTimeString('en-GB', {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={thread.id}
                  onMouseDown={() => {
                    didLongPressRef.current = false;
                    longPressTimer.current = window.setTimeout(() => {
                      didLongPressRef.current = true;
                      setCardMenuThread(thread);
                    }, 450);
                  }}
                  onMouseUp={() => {
                    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
                  }}
                  onMouseLeave={() => {
                    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
                  }}
                  onTouchStart={(e) => {
                    didLongPressRef.current = false;
                    swipeStartX.current = e.touches[0]?.clientX ?? null;
                    longPressTimer.current = window.setTimeout(() => {
                      didLongPressRef.current = true;
                      setCardMenuThread(thread);
                    }, 450);
                  }}
                  onTouchMove={() => {
                    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
                  }}
                  onTouchEnd={(e) => {
                    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
                    if (swipeStartX.current !== null) {
                      const endX = e.changedTouches[0]?.clientX ?? swipeStartX.current;
                      if (endX - swipeStartX.current < -75) {
                        void onToggleArchiveChat(thread.id);
                      }
                    }
                    swipeStartX.current = null;
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setCardMenuThread(thread);
                  }}
                  className={`rounded-2xl p-2.5 flex items-center gap-3 transition-colors ${
                    isSelected ? 'bg-[#EEF1FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (didLongPressRef.current) {
                        didLongPressRef.current = false;
                        return;
                      }
                      openThread(thread.id);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <Avatar src={display.photoUrl} name={display.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{display.name}</span>
                          {isMuted && <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        </p>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {timeStr}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                          {renderPreviewReceipt(thread)}
                          <span className="truncate">{thread.lastMessageText}</span>
                        </p>
                        {unreadForMe > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#435DF9] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                            {unreadForMe}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Bar matching Screen 6 mockup: Home icon | + New Chat pill | Profile icon */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-white via-white/95 to-transparent pt-4 pb-4 px-5 flex items-center justify-between gap-4">
          <button
            type="button"
            aria-label="Go to Schedule"
            onClick={() => onNavigateView('schedule')}
            className="w-11 h-11 rounded-2xl hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <Home className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setSheetMode('menu')}
            className="min-h-[46px] px-6 rounded-full bg-[#111827] hover:bg-slate-800 text-white text-sm font-semibold shadow-lg inline-flex items-center gap-2 transition-transform active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            aria-label="Go to Profile"
            onClick={() => onNavigateView('profile')}
            className="w-11 h-11 rounded-2xl hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <UserIcon className="w-5 h-5" />
          </button>
        </div>
      </section>

      {/* RIGHT COLUMN: Chat Room */}
      <section className={`${mobileShowRoom ? 'flex' : 'hidden md:flex'} flex-1 h-full min-h-0 min-w-0`}>
        {activeThread ? (
          <ChatRoomPanel
            key={activeThread.id}
            thread={activeThread}
            messages={messagesByChat[activeThread.id] || []}
            currentUid={currentUid}
            directory={directory}
            contacts={contacts}
            onBackMobile={() => setMobileShowRoom(false)}
            onSendMessage={onSendMessage}
            onEditMessage={onEditMessage}
            onCommunityMemberAction={onCommunityMemberAction}
            onLeaveCommunity={onLeaveCommunity}
            onAddCommunityMember={onAddCommunityMember}
            onUpdateCommunityDescription={onUpdateCommunityDescription}
            registerRoomBackHandler={(fn) => {
              roomBackHandlerRef.current = fn;
            }}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EEF1FF] text-[#435DF9] flex items-center justify-center mb-4">
              <MessageSquarePlus className="w-7 h-7" />
            </div>
            <h2 className="text-base font-bold text-slate-900">Select or start a conversation</h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Send messages, PDF or Excel documents, links, images, and voice notes to your team.
            </p>
          </div>
        )}
      </section>

      {/* White Overlay: Connection Requests Modal (from 3-dots menu) */}
      {requestsModalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setRequestsModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Connection Requests"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[82dvh] flex flex-col overflow-hidden touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">Connection Requests</h2>
                  {incomingRequests.length > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#435DF9] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                      {incomingRequests.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Close connection requests"
                  onClick={() => setRequestsModalOpen(false)}
                  className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {incomingRequests.length === 0 ? (
                  <div className="py-8 text-center space-y-1.5">
                    <p className="text-sm font-semibold text-slate-700">No pending requests</p>
                    <p className="text-xs text-slate-400">
                      When teammates add you from New Contact, their requests appear here.
                    </p>
                  </div>
                ) : (
                  incomingRequests.map((req) => {
                    const requester = memberMap.get(req.fromUid);
                    if (!requester) return null;
                    return (
                      <div
                        key={req.id}
                        data-testid="incoming-contact-request"
                        className="p-3.5 rounded-2xl bg-[#F5F7FF] border border-[#435DF9]/20 space-y-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar src={requester.photoUrl} name={requester.name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 truncate">{requester.name}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {requester.division} · wants to connect
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => void onRespondContactRequest(req.id, true)}
                            className="h-9 rounded-full bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs font-semibold transition-colors"
                          >
                            Connect?
                          </button>
                          <button
                            type="button"
                            onClick={() => void onRespondContactRequest(req.id, false)}
                            className="h-9 rounded-full bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors"
                          >
                            Not today
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* White Overlay: Long-Press Action Sheet on Chat Row */}
      {cardMenuThread && (() => {
        const cardDisplay = resolveThreadDisplay(cardMenuThread, currentUid, memberMap);
        return (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setCardMenuThread(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Chat options for ${cardDisplay.name}`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xl space-y-1.5 touch-auto overscroll-contain animate-sheet-up"
            >
            <div className="px-2 pb-2 border-b border-slate-100 flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900 truncate">{cardDisplay.name}</p>
              <button
                type="button"
                aria-label="Close chat options"
                onClick={() => setCardMenuThread(null)}
                className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={async () => {
                await onToggleArchiveChat(cardMenuThread.id);
                setCardMenuThread(null);
              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-3"
            >
              <Archive className="w-4 h-4 text-[#435DF9]" />
              <span>
                {cardMenuThread.archivedBy.includes(currentUid) ? 'Unarchive Chat' : 'Archive Chat'}
              </span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await onToggleMuteChat(cardMenuThread.id);
                setCardMenuThread(null);
              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-3"
            >
              <BellOff className="w-4 h-4 text-slate-500" />
              <span>
                {cardMenuThread.mutedBy.includes(currentUid) ? 'Unmute Notifications' : 'Silent'}
              </span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteChat(cardMenuThread.id);
                if (selectedChatId === cardMenuThread.id) setSelectedChatId(null);
                setCardMenuThread(null);
              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-700 text-sm font-semibold flex items-center gap-3"
            >
              <Trash2 className="w-4 h-4 text-slate-500" />
              <span>Delete</span>
            </button>
          </div>
        </div>
        </ModalPortal>
        );
      })()}

      {/* White Overlay: + NEW CHAT ACTION SHEET */}
      {sheetMode !== 'closed' && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setSheetMode('closed')}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="New chat menu"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[88dvh] overflow-y-auto p-6 touch-auto overscroll-contain animate-sheet-up"
            >
            {sheetMode === 'menu' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setSheetMode('new_chat')}
                  className="w-full p-4 rounded-2xl hover:bg-slate-50 border border-slate-100 flex items-center gap-3.5 text-left transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                    <MessageSquarePlus className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">New Chat</p>
                    <p className="text-xs text-slate-500">Send a message to your connected contact</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setContactSearchQuery('');
                    setSheetMode('new_contact');
                  }}
                  className="w-full p-4 rounded-2xl hover:bg-slate-50 border border-slate-100 flex items-center gap-3.5 text-left transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                    <UserPlus className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">New Contact</p>
                    <p className="text-xs text-slate-500">Search app directory to connect with people</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedCommunityMemberIds([]);
                    setSheetMode('community_members');
                  }}
                  className="w-full p-4 rounded-2xl hover:bg-slate-50 border border-slate-100 flex items-center gap-3.5 text-left transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">New Community</p>
                    <p className="text-xs text-slate-500">Join or create a team community</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSheetMode('closed')}
                  className="w-full mt-2 min-h-[48px] rounded-full bg-[#111827] text-white text-sm font-semibold"
                >
                  Cancel
                </button>
              </div>
            )}

            {sheetMode === 'new_chat' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">Select Contact</h2>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setSheetMode('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {connectedMembers.map((member) => (
                    <button
                      key={member.uid}
                      type="button"
                      onClick={() => handleOpenQuickChat(member)}
                      className="w-full p-3 rounded-2xl hover:bg-slate-50 border border-slate-100 flex items-center gap-3 text-left"
                    >
                      <Avatar src={member.photoUrl} name={member.name} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">{member.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {member.division} · {member.jobTitle}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Find Contacts in App Directory (Connect / Add / Pending / Connect? | Not today) */}
            {sheetMode === 'new_contact' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">New Contact</h2>
                    <p className="text-xs text-slate-500">Find people available in Flow Workspace</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setSheetMode('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={contactSearchQuery}
                    onChange={(e) => setContactSearchQuery(e.target.value)}
                    placeholder="Search name, division, or email..."
                    className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#435DF9]"
                  />
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {filteredDirectoryForAdd.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      No matching contacts found in Flow Workspace.
                    </p>
                  ) : (
                    filteredDirectoryForAdd.map((member) => {
                      const status = getContactConnectionStatus(
                        currentUid,
                        member.uid,
                        connectedUids,
                        contactRequests
                      );
                      const incomingReq =
                        status === 'incoming'
                          ? contactRequests.find(
                              (r) =>
                                r.status === 'pending' &&
                                r.fromUid === member.uid &&
                                r.toUid === currentUid
                            )
                          : null;

                      return (
                        <div
                          key={member.uid}
                          data-testid="directory-contact-row"
                          className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={member.photoUrl} name={member.name} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">{member.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {member.division} · {member.company || 'Flow Workspace'}
                              </p>
                            </div>
                          </div>

                          {status === 'connect' && (
                            <button
                              type="button"
                              onClick={() => void handleOpenQuickChat(member)}
                              className="px-3.5 py-1.5 rounded-full bg-[#EEF1FF] text-[#435DF9] text-xs font-semibold shrink-0 hover:bg-[#435DF9] hover:text-white transition-colors"
                            >
                              Connect
                            </button>
                          )}

                          {status === 'add' && (
                            <button
                              type="button"
                              onClick={() => void onSendContactRequest(member.uid)}
                              className="px-4 py-1.5 rounded-full bg-[#111827] hover:bg-[#435DF9] text-white text-xs font-semibold shrink-0 transition-colors"
                            >
                              Add
                            </button>
                          )}

                          {status === 'pending' && (
                            <span className="px-3.5 py-1.5 rounded-full bg-slate-200/80 text-slate-600 text-xs font-semibold shrink-0">
                              Pending
                            </span>
                          )}

                          {status === 'incoming' && incomingReq && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void onRespondContactRequest(incomingReq.id, true)}
                                className="px-2.5 py-1.5 rounded-full bg-[#435DF9] text-white text-[11px] font-semibold"
                              >
                                Connect?
                              </button>
                              <button
                                type="button"
                                onClick={() => void onRespondContactRequest(incomingReq.id, false)}
                                className="px-2.5 py-1.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold"
                              >
                                Not today
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {sheetMode === 'community_members' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">New Community</h2>
                    <p className="text-xs text-slate-500">Select members to add to this group</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setSheetMode('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {connectedMembers.map((member) => {
                    const checked = selectedCommunityMemberIds.includes(member.uid);
                    return (
                      <button
                        key={member.uid}
                        type="button"
                        onClick={() =>
                          setSelectedCommunityMemberIds((prev) =>
                            prev.includes(member.uid)
                              ? prev.filter((id) => id !== member.uid)
                              : [...prev, member.uid]
                          )
                        }
                        className={`w-full p-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors ${
                          checked
                            ? 'bg-[#EEF1FF] border-[#435DF9]'
                            : 'bg-white border-slate-200/80 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={member.photoUrl} name={member.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">{member.name}</p>
                            <p className="text-xs text-slate-500 truncate">{member.division}</p>
                          </div>
                        </div>
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center ${
                            checked ? 'bg-[#435DF9] text-white' : 'border border-slate-300'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={selectedCommunityMemberIds.length === 0}
                  onClick={() => setSheetMode('community_details')}
                  className="w-full min-h-[46px] rounded-2xl bg-[#435DF9] text-white text-sm font-semibold disabled:opacity-50"
                >
                  Next ({selectedCommunityMemberIds.length} selected)
                </button>
              </div>
            )}

            {sheetMode === 'community_details' && (
              <form onSubmit={handleFinishCommunity} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">Community Details</h2>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setSheetMode('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-4">
                  <label className="w-16 h-16 rounded-2xl bg-slate-100 border border-dashed border-slate-300 hover:border-[#435DF9] flex items-center justify-center overflow-hidden cursor-pointer shrink-0">
                    {commPhoto ? (
                      <img
                        src={commPhoto}
                        alt="Community photo"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Camera className="w-6 h-6 text-slate-400" />
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadCommPhoto}
                      className="hidden"
                    />
                  </label>
                  <div className="flex-1">
                    <label htmlFor="comm-name" className="block text-xs font-semibold text-slate-600 mb-1">
                      Group Name <span className="text-[#435DF9]">*</span>
                    </label>
                    <input
                      id="comm-name"
                      type="text"
                      required
                      value={commName}
                      onChange={(e) => setCommName(e.target.value)}
                      placeholder="e.g. Operations Hub"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    />
                  </div>
                </div>

                {commPhotoNotice && (
                  <p role="alert" className="text-xs font-medium text-slate-700 bg-slate-100 px-3 py-2 rounded-xl">
                    {commPhotoNotice}
                  </p>
                )}

                <div>
                  <label htmlFor="comm-desc" className="block text-xs font-semibold text-slate-600 mb-1">
                    Group Description
                  </label>
                  <textarea
                    id="comm-desc"
                    rows={3}
                    value={commDesc}
                    onChange={(e) => setCommDesc(e.target.value)}
                    placeholder="Describe the purpose of this community..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm resize-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[46px] rounded-2xl bg-[#435DF9] text-white text-sm font-semibold"
                >
                  Create Community
                </button>
              </form>
            )}
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
