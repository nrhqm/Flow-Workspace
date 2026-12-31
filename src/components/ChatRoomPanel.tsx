import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCheck,
  Crown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  LogOut,
  Mail,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Shield,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type {
  ChatAttachment,
  ChatMessage,
  ChatThread,
  DirectoryMember,
  MessageKind,
  PersonalContact,
} from '../types/workspace';
import {
  canEditChatMessage,
  canManageCommunity,
  formatDurationSeconds,
  formatFileSize,
  formatLastSeenLabel,
  generateDeterministicWaveform,
  normalizeUrl,
} from '../utils/workspaceLogic';
import { sanitizeSafeExternalUrl, validateAndSanitizeUpload } from '../utils/security';
import {
  convertImageFileToWebp,
  downloadDocumentBlob,
  downloadImageInOriginalFormat,
} from '../utils/mediaUtils';
import { Avatar } from './Avatar';
import { ModalPortal } from './ModalPortal';
import { VoiceNotePlayer } from './VoiceNotePlayer';

interface ChatRoomPanelProps {
  thread: ChatThread;
  messages: ChatMessage[];
  currentUid: string;
  directory: DirectoryMember[];
  contacts: PersonalContact[];
  onBackMobile: () => void;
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
  registerRoomBackHandler?: (handler: (() => boolean) | null) => void;
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read audio recording.'));
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

function resampleWaveform(samples: number[], targetBars = 28): number[] {
  if (samples.length === 0) {
    return generateDeterministicWaveform(`vn-${Date.now()}`, targetBars);
  }
  const result: number[] = [];
  for (let i = 0; i < targetBars; i += 1) {
    const start = Math.floor((i * samples.length) / targetBars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * samples.length) / targetBars));
    let sum = 0;
    for (let j = start; j < end && j < samples.length; j += 1) {
      sum += samples[j];
    }
    const avg = sum / Math.max(1, end - start);
    result.push(Math.max(24, Math.min(100, Math.round(avg))));
  }
  return result;
}

export const ChatRoomPanel: React.FC<ChatRoomPanelProps> = ({
  thread,
  messages,
  currentUid,
  directory,
  contacts,
  onBackMobile,
  onSendMessage,
  onEditMessage,
  onCommunityMemberAction,
  onLeaveCommunity,
  onAddCommunityMember,
  onUpdateCommunityDescription,
  registerRoomBackHandler,
}) => {
  const [text, setText] = useState('');
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkError, setLinkError] = useState('');

  // Voice recording with real microphone MediaRecorder + live level meter
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>([30, 45, 35, 55, 40, 60, 35, 48]);
  const [micNotice, setMicNotice] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const sampledLevelsRef = useRef<number[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const levelTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);

  // Info Drawer (Contact Info or Community Info + Members Admin Management + Leave + Add Member)
  const [infoOpen, setInfoOpen] = useState(false);
  const [membersExpanded, setMembersExpanded] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addMemberQuery, setAddMemberQuery] = useState('');
  const [memberActionTarget, setMemberActionTarget] = useState<DirectoryMember | null>(null);
  const [adminFeedback, setAdminFeedback] = useState('');
  const memberLongPressRef = useRef<number | null>(null);

  // Message long-press edit (1-minute window)
  const [messageMenuTarget, setMessageMenuTarget] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [editMessageError, setEditMessageError] = useState('');
  const msgLongPressRef = useRef<number | null>(null);

  // Editable Community Description (Admins only)
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(thread.description || '');
  const [descSaving, setDescSaving] = useState(false);

  // Fullscreen image viewer inside chat (White overlay, tap anywhere to exit, NO X button)
  const [lightboxImage, setLightboxImage] = useState<ChatAttachment | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [thread.id, messages.length]);

  const cleanupRecordingResources = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (levelTimerRef.current) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
    };
  }, []);

  useEffect(() => {
    if (!registerRoomBackHandler) return;
    registerRoomBackHandler(() => {
      if (editingMessage) {
        setEditingMessage(null);
        return true;
      }
      if (messageMenuTarget) {
        setMessageMenuTarget(null);
        return true;
      }
      if (lightboxImage) {
        setLightboxImage(null);
        return true;
      }
      if (memberActionTarget) {
        setMemberActionTarget(null);
        return true;
      }
      if (addMemberOpen) {
        setAddMemberOpen(false);
        return true;
      }
      if (infoOpen) {
        setInfoOpen(false);
        return true;
      }
      if (linkModalOpen) {
        setLinkModalOpen(false);
        return true;
      }
      if (attachMenuOpen) {
        setAttachMenuOpen(false);
        return true;
      }
      return false;
    });
    return () => registerRoomBackHandler(null);
  }, [
    lightboxImage,
    memberActionTarget,
    addMemberOpen,
    infoOpen,
    linkModalOpen,
    attachMenuOpen,
    registerRoomBackHandler,
  ]);

  const memberMap = useMemo(() => new Map(directory.map((m) => [m.uid, m])), [directory]);
  const leftMemberIds = useMemo(() => thread.leftMemberIds || [], [thread.leftMemberIds]);
  const hasCurrentUserLeft = thread.type === 'community' && leftMemberIds.includes(currentUid);

  const otherMember = useMemo(() => {
    if (thread.type !== 'direct') return null;
    const otherUid = thread.memberIds.find((id) => id !== currentUid);
    return otherUid ? memberMap.get(otherUid) || null : null;
  }, [thread, currentUid, memberMap]);

  const matchingContact = useMemo(() => {
    if (!otherMember) return null;
    return contacts.find((c) => c.name.toLowerCase() === otherMember.name.toLowerCase()) || null;
  }, [otherMember, contacts]);

  const communityMembers = useMemo(
    () =>
      thread.memberIds
        .map((uid) => memberMap.get(uid))
        .filter((m): m is DirectoryMember => Boolean(m)),
    [thread.memberIds, memberMap]
  );

  const activeCommunityMemberCount = useMemo(
    () => thread.memberIds.filter((uid) => !leftMemberIds.includes(uid)).length,
    [thread.memberIds, leftMemberIds]
  );

  const addableMembers = useMemo(() => {
    const q = addMemberQuery.trim().toLowerCase();
    return directory.filter((m) => {
      if (m.uid === currentUid) return false;
      const isAlreadyActive = thread.memberIds.includes(m.uid) && !leftMemberIds.includes(m.uid);
      if (isAlreadyActive) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q) ||
        m.company.toLowerCase().includes(q)
      );
    });
  }, [directory, currentUid, thread.memberIds, leftMemberIds, addMemberQuery]);

  const isCurrentUserAdmin = canManageCommunity(thread, currentUid);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasCurrentUserLeft) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    await onSendMessage({ chatId: thread.id, text: trimmed, kind: 'text' });
  };

  const handleSendFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || hasCurrentUserLeft) return;
    setAttachMenuOpen(false);
    setMicNotice('');

    const isImageCandidate =
      file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(file.name);
    const guard = await validateAndSanitizeUpload(file, isImageCandidate ? 'image' : 'document');
    if (!guard.ok) {
      setMicNotice(guard.error || 'Selected file was blocked for security reasons.');
      setTimeout(() => setMicNotice(''), 4500);
      e.target.value = '';
      return;
    }

    if (guard.detectedKind === 'image') {
      try {
        const converted = await convertImageFileToWebp(file);
        await onSendMessage({
          chatId: thread.id,
          text: guard.sanitizedName,
          kind: 'image',
          attachment: {
            name: guard.sanitizedName,
            mimeType: 'image/webp',
            originalMimeType: converted.originalMimeType,
            originalWidth: converted.originalWidth,
            originalHeight: converted.originalHeight,
            sizeLabel: converted.sizeLabel,
            url: converted.webpDataUrl,
          },
        });
      } catch {
        setMicNotice('Unable to decode this image file. Please select a valid JPG, PNG, or WebP.');
        setTimeout(() => setMicNotice(''), 4000);
      }
    } else {
      if (file.size > 550 * 1024) {
        setMicNotice('File size exceeds 550 KB limit for direct chat sharing.');
        setTimeout(() => setMicNotice(''), 4500);
        e.target.value = '';
        return;
      }
      try {
        const docDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error('Failed to read file.'));
          reader.readAsDataURL(file);
        });
        const isExcel = guard.detectedKind === 'excel';
        await onSendMessage({
          chatId: thread.id,
          text: guard.sanitizedName,
          kind: 'file',
          attachment: {
            name: guard.sanitizedName,
            mimeType:
              file.type ||
              (isExcel
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'application/pdf'),
            sizeLabel: formatFileSize(file.size),
            url: docDataUrl,
          },
        });
      } catch {
        setMicNotice('Unable to read this file. Please try another PDF or Excel document.');
        setTimeout(() => setMicNotice(''), 4000);
      }
    }
    e.target.value = '';
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasCurrentUserLeft) return;
    const normalized = normalizeUrl(linkUrl);
    if (!normalized) {
      setLinkError('Only valid http:// or https:// links are allowed.');
      return;
    }
    setLinkError('');
    const displayName = linkLabel.trim() || linkUrl.trim().replace(/^https?:\/\//i, '');
    await onSendMessage({
      chatId: thread.id,
      text: displayName,
      kind: 'link',
      attachment: {
        name: displayName,
        mimeType: 'text/uri-list',
        sizeLabel: 'Web',
        url: normalized,
      },
    });
    setLinkUrl('');
    setLinkLabel('');
    setLinkModalOpen(false);
    setAttachMenuOpen(false);
  };

  const startVoiceRecording = async () => {
    if (hasCurrentUserLeft) return;
    setMicNotice('');
    audioChunksRef.current = [];
    sampledLevelsRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicNotice('Microphone recording is not supported on this browser.');
      setTimeout(() => setMicNotice(''), 4000);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      // Live amplitude analyser for authentic mic waveform visualization
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          levelTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(dataArray);
            let sumSquares = 0;
            for (let i = 0; i < dataArray.length; i += 1) {
              const norm = (dataArray[i] - 128) / 128;
              sumSquares += norm * norm;
            }
            const rms = Math.sqrt(sumSquares / dataArray.length);
            const pct = Math.max(22, Math.min(100, Math.round(24 + rms * 260)));
            sampledLevelsRef.current.push(pct);
            setLiveLevels((prev) => [...prev.slice(-11), pct]);
          }, 120);
        }
      } catch {
        // Proceed without visual analyser if AudioContext is blocked
      }

      recorder.start(250);
      recordStartMsRef.current = Date.now();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        const elapsedSec = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordSeconds(elapsedSec);
      }, 250);
    } catch {
      cleanupRecordingResources();
      setRecording(false);
      setMicNotice('Please allow microphone access to record voice notes.');
      setTimeout(() => setMicNotice(''), 4000);
    }
  };

  const cancelVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    audioChunksRef.current = [];
    sampledLevelsRef.current = [];
    cleanupRecordingResources();
    setRecording(false);
    setRecordSeconds(0);
  };

  const stopAndSendVoiceRecording = async () => {
    const recorder = mediaRecorderRef.current;
    const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
    const capturedLevels = [...sampledLevelsRef.current];

    setRecording(false);
    setRecordSeconds(0);

    if (!recorder || recorder.state === 'inactive') {
      cleanupRecordingResources();
      return;
    }

    const recordedBlob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const resolvedMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: resolvedMime });
        cleanupRecordingResources();
        resolve(blob);
      };
      try {
        recorder.requestData();
      } catch {
        // some browsers emit final chunk automatically on stop
      }
      recorder.stop();
    });

    if (recordedBlob.size === 0) {
      setMicNotice('Voice note was too short. Hold or speak a little longer.');
      setTimeout(() => setMicNotice(''), 3500);
      return;
    }

    if (recordedBlob.size > 650 * 1024) {
      setMicNotice('Voice note exceeded sync size limit. Please keep clips concise.');
      setTimeout(() => setMicNotice(''), 4000);
      return;
    }

    let audioUrl = '';
    try {
      audioUrl = await blobToDataUrl(recordedBlob);
    } catch {
      audioUrl = URL.createObjectURL(recordedBlob);
    }

    const mime = recordedBlob.type || 'audio/webm';
    const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';

    await onSendMessage({
      chatId: thread.id,
      text: `Voice note (${formatDurationSeconds(elapsedSec)})`,
      kind: 'voice',
      attachment: {
        name: `voice-note-${Date.now().toString(36)}.${ext}`,
        mimeType: mime,
        sizeLabel: formatFileSize(recordedBlob.size),
        url: audioUrl,
        durationSec: elapsedSec,
        waveform: resampleWaveform(capturedLevels, 28),
      },
    });
  };

  const renderReceipt = (status: ChatMessage['status']) => {
    if (status === 'sent') {
      return <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Sent" />;
    }
    if (status === 'delivered') {
      return <CheckCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Delivered" />;
    }
    return <CheckCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-label="Read" />;
  };

  const runMemberAction = async (action: 'make_admin' | 'make_member' | 'kick') => {
    if (!memberActionTarget) return;
    const res = await onCommunityMemberAction(thread.id, memberActionTarget.uid, action);
    if (!res.ok && res.error) {
      setAdminFeedback(res.error);
    } else {
      setAdminFeedback(
        action === 'make_admin'
          ? `${memberActionTarget.name} is now an Admin.`
          : action === 'make_member'
            ? `${memberActionTarget.name} is now a Member.`
            : `${memberActionTarget.name} was removed from the community.`
      );
    }
    setMemberActionTarget(null);
    setTimeout(() => setAdminFeedback(''), 3500);
  };

  const handleLeaveClick = async () => {
    const res = await onLeaveCommunity(thread.id);
    if (res.ok) {
      setAdminFeedback('You left the community.');
      setMembersExpanded(true);
    } else if (res.error) {
      setAdminFeedback(res.error);
    }
    setTimeout(() => setAdminFeedback(''), 3500);
  };

  const handleAddMemberClick = async (member: DirectoryMember) => {
    const res = await onAddCommunityMember(thread.id, member.uid);
    if (res.ok) {
      setAdminFeedback(`${member.name} was added to the community.`);
      setAddMemberQuery('');
    } else if (res.error) {
      setAdminFeedback(res.error);
    }
    setTimeout(() => setAdminFeedback(''), 3500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col h-full bg-[#EFEAE2]/55 relative overflow-hidden animate-slide-left">
      {/* Chat Header */}
      <div className="bg-white border-b border-slate-200/80 px-4 py-3 flex items-center justify-between gap-3 shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            aria-label="Back to chats"
            onClick={onBackMobile}
            className="md:hidden min-h-[40px] min-w-[40px] -ml-1 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl hover:bg-slate-50 p-1 -m-1 transition-colors"
          >
            <Avatar
              src={
                thread.type === 'direct' && otherMember
                  ? otherMember.photoUrl
                  : thread.photoUrl
              }
              name={
                thread.type === 'direct' && otherMember
                  ? otherMember.name
                  : thread.name
              }
              size="md"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 truncate">
                {thread.type === 'direct' && otherMember ? otherMember.name : thread.name}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {thread.type === 'community'
                  ? `${activeCommunityMemberCount} active members · Tap for group info`
                  : formatLastSeenLabel(otherMember || undefined)}
              </p>
            </div>
          </button>
        </div>

        <button
          type="button"
          aria-label="View chat info"
          onClick={() => setInfoOpen(true)}
          className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-3">
        {messages.map((msg) => {
          const isOwn = msg.senderId === currentUid;
          const timeStr = new Date(msg.createdAt).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <div key={msg.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
              <div
                onMouseDown={() => {
                  if (!isOwn || msg.kind !== 'text') return;
                  msgLongPressRef.current = window.setTimeout(() => {
                    setEditMessageError('');
                    setMessageMenuTarget(msg);
                  }, 450);
                }}
                onMouseUp={() => {
                  if (msgLongPressRef.current) window.clearTimeout(msgLongPressRef.current);
                }}
                onMouseLeave={() => {
                  if (msgLongPressRef.current) window.clearTimeout(msgLongPressRef.current);
                }}
                onTouchStart={() => {
                  if (!isOwn || msg.kind !== 'text') return;
                  msgLongPressRef.current = window.setTimeout(() => {
                    setEditMessageError('');
                    setMessageMenuTarget(msg);
                  }, 450);
                }}
                onTouchEnd={() => {
                  if (msgLongPressRef.current) window.clearTimeout(msgLongPressRef.current);
                }}
                onTouchMove={() => {
                  if (msgLongPressRef.current) window.clearTimeout(msgLongPressRef.current);
                }}
                onContextMenu={(e) => {
                  if (!isOwn || msg.kind !== 'text') return;
                  e.preventDefault();
                  setEditMessageError('');
                  setMessageMenuTarget(msg);
                }}
                className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                  isOwn
                    ? 'bg-[#435DF9] text-white rounded-br-md'
                    : 'bg-white text-slate-900 border border-slate-200/70 rounded-bl-md'
                }`}
              >
                {!isOwn && thread.type === 'community' && (
                  <p className="text-[11px] font-bold text-[#435DF9] mb-1">{msg.senderName}</p>
                )}

                {/* FILE Card */}
                {msg.kind === 'file' && msg.attachment && (
                  <div
                    className={`mb-1.5 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl ${
                      isOwn ? 'bg-white/15' : 'bg-slate-50 border border-slate-200/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {msg.attachment.name.toLowerCase().endsWith('.xlsx') ||
                      msg.attachment.name.toLowerCase().endsWith('.xls') ? (
                        <FileSpreadsheet className="w-5 h-5 text-slate-600 shrink-0" />
                      ) : (
                        <FileText className="w-5 h-5 text-[#435DF9] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{msg.attachment.name}</p>
                        <p
                          className={`text-[11px] tabular-nums ${
                            isOwn ? 'text-indigo-100' : 'text-slate-400'
                          }`}
                        >
                          {msg.attachment.sizeLabel}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Download ${msg.attachment.name}`}
                      onClick={() => downloadDocumentBlob(msg.attachment!.name, msg.attachment!.url)}
                      className={`p-1.5 rounded-lg shrink-0 ${
                        isOwn ? 'hover:bg-white/15 text-white' : 'hover:bg-slate-200 text-slate-600'
                      }`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* LINK Card */}
                {msg.kind === 'link' && msg.attachment && (() => {
                  const safeHref = sanitizeSafeExternalUrl(msg.attachment.url);
                  if (!safeHref) return null;
                  return (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mb-1.5 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl transition-opacity hover:opacity-90 ${
                        isOwn ? 'bg-white/15 text-white' : 'bg-slate-50 border border-slate-200/80 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Link2 className={`w-4 h-4 shrink-0 ${isOwn ? 'text-indigo-100' : 'text-[#435DF9]'}`} />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold underline truncate">{msg.attachment.name}</p>
                          <p className={`text-[11px] ${isOwn ? 'text-indigo-100' : 'text-slate-400'}`}>
                            Web · Tap to open link
                          </p>
                        </div>
                      </div>
                      <ExternalLink className="w-4 h-4 shrink-0 opacity-80" />
                    </a>
                  );
                })()}

                {/* IMAGE Card */}
                {msg.kind === 'image' && msg.attachment && (
                  <div className="mb-1.5 space-y-2 w-full max-w-[280px]">
                    <button
                      type="button"
                      onClick={() => setLightboxImage(msg.attachment!)}
                      className="block w-full rounded-xl overflow-hidden border border-black/10 bg-slate-100"
                    >
                      <img
                        src={msg.attachment.url}
                        alt={msg.attachment.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-52 object-cover block"
                      />
                    </button>
                    <div
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs ${
                        isOwn ? 'bg-white/15' : 'bg-slate-50 border border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate font-medium">{msg.attachment.name}</span>
                        <span className="opacity-70 tabular-nums shrink-0">
                          {msg.attachment.sizeLabel}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Download original ${msg.attachment.name}`}
                        onClick={() =>
                          downloadImageInOriginalFormat({
                            srcUrl: msg.attachment!.url,
                            fileName: msg.attachment!.name,
                            originalMimeType: msg.attachment!.originalMimeType,
                            originalWidth: msg.attachment!.originalWidth,
                            originalHeight: msg.attachment!.originalHeight,
                          })
                        }
                        className="p-1 rounded-lg hover:bg-black/10 shrink-0"
                        title="Download original format"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* VOICE NOTE */}
                {msg.kind === 'voice' && msg.attachment && (
                  <div className="mb-1">
                    <VoiceNotePlayer
                      audioUrl={msg.attachment.url}
                      durationSec={msg.attachment.durationSec || 12}
                      waveform={msg.attachment.waveform || generateDeterministicWaveform(msg.id, 28)}
                      isOwn={isOwn}
                    />
                  </div>
                )}

                {msg.text && msg.kind === 'text' && (
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{msg.text}</p>
                )}
                {msg.text && msg.kind !== 'text' && msg.kind !== 'voice' && msg.text !== msg.attachment?.name && (
                  <p className="text-xs leading-relaxed opacity-90 mt-1">{msg.text}</p>
                )}

                <div
                  className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                    isOwn ? 'text-indigo-100' : 'text-slate-400'
                  }`}
                >
                  {msg.editedAt && <span className="opacity-85">edited</span>}
                  <span>{timeStr}</span>
                  {isOwn && renderReceipt(msg.status)}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={feedEndRef} className="h-px" aria-hidden="true" />
      </div>

      {/* Microphone Feedback Notice */}
      {micNotice && (
        <div className="mx-4 mb-2 px-3.5 py-2 rounded-2xl bg-white border border-slate-200 text-xs font-medium text-slate-700 shadow-sm animate-slide-down">
          {micNotice}
        </div>
      )}

      {/* Attachment Popover */}
      {attachMenuOpen && !hasCurrentUserLeft && (
        <div className="mx-4 mb-2 p-3 bg-white rounded-2xl border border-slate-200 shadow-lg flex flex-wrap gap-2 animate-sheet-up">
          <label className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer">
            <FileText className="w-4 h-4 text-[#435DF9]" />
            <span>Upload File</span>
            <input
              type="file"
              accept=".pdf,.xls,.xlsx,.csv"
              onChange={handleSendFile}
              className="hidden"
            />
          </label>
          <label className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer">
            <ImageIcon className="w-4 h-4 text-[#435DF9]" />
            <span>Photo</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleSendFile}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setLinkModalOpen(true)}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-2"
          >
            <Link2 className="w-4 h-4 text-[#435DF9]" />
            <span>Use Link</span>
          </button>
        </div>
      )}

      {/* Composer or Left-Community Read-Only Bar */}
      {hasCurrentUserLeft ? (
        <div className="bg-white border-t border-slate-200/80 px-4 py-3.5 text-center text-xs font-medium text-slate-500 shrink-0">
          You left this community. An admin can add you back anytime.
        </div>
      ) : (
        <form
          onSubmit={handleSendText}
          className="w-full min-w-0 bg-white border-t border-slate-200/80 px-3 sm:px-4 pt-3 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.35rem))] flex items-center gap-2 shrink-0"
        >
          {recording ? (
            <>
              <button
                type="button"
                aria-label="Cancel voice recording"
                onClick={cancelVoiceRecording}
                className="h-11 w-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-2xl bg-[#EEF1FF] border border-[#435DF9]/25 flex items-center justify-between gap-2 animate-slide-down overflow-hidden">
                <div className="flex items-center gap-2 shrink-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#435DF9] animate-pulse" />
                  <span className="text-xs font-semibold text-[#435DF9] tabular-nums">
                    {formatDurationSeconds(recordSeconds)}
                  </span>
                </div>
                <div className="flex-1 min-w-0 flex items-center justify-center gap-[3px] h-5 overflow-hidden" aria-hidden="true">
                  {liveLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(22, Math.min(100, lvl))}%` }}
                      className="w-1 rounded-full bg-[#435DF9] transition-all duration-100 shrink-0"
                    />
                  ))}
                </div>
                <span className="text-[11px] font-medium text-[#435DF9]/80 shrink-0 hidden sm:inline">Recording</span>
              </div>
              <button
                type="button"
                aria-label="Stop and send voice note"
                onClick={() => void stopAndSendVoiceRecording()}
                className="h-11 w-11 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white flex items-center justify-center shrink-0 transition-transform active:scale-95"
              >
                <Send className="w-5 h-5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label="Attach file, image, or link"
                onClick={() => setAttachMenuOpen((v) => !v)}
                className="h-11 w-11 rounded-xl hover:bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
              >
                <Paperclip className="w-5 h-5" />
              </button>

              <textarea
                rows={1}
                inputMode="text"
                enterKeyHint="send"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (text.trim()) {
                      void handleSendText(e as unknown as React.FormEvent);
                    }
                  }
                }}
                placeholder="Type a message..."
                className="flex-1 min-w-0 w-0 min-h-[44px] max-h-28 py-2.5 px-4 rounded-2xl bg-slate-100/90 border border-transparent focus:bg-white focus:border-[#435DF9] text-sm text-slate-900 resize-none leading-5"
              />

              {text.trim() ? (
                <button
                  type="submit"
                  aria-label="Send message"
                  className="h-11 w-11 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white flex items-center justify-center shrink-0"
                >
                  <Send className="w-5 h-5" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Record voice note"
                  onClick={() => void startVoiceRecording()}
                  className="h-11 w-11 rounded-2xl bg-[#111827] hover:bg-slate-800 text-white flex items-center justify-center shrink-0 transition-transform active:scale-95"
                >
                  <Mic className="w-5 h-5" />
                </button>
              )}
            </>
          )}
        </form>
      )}

      {/* White Overlay: Link Attachment Modal */}
      {linkModalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setLinkModalOpen(false)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSendLink}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl p-5 shadow-2xl space-y-3.5 touch-auto overscroll-contain animate-sheet-up"
            >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Share Link</h3>
              <button
                type="button"
                aria-label="Close link modal"
                onClick={() => setLinkModalOpen(false)}
                className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="chat-link-url" className="block text-xs font-semibold text-slate-600 mb-1">
                Link URL
              </label>
              <input
                id="chat-link-url"
                type="text"
                required
                value={linkUrl}
                onChange={(e) => {
                  setLinkUrl(e.target.value);
                  if (linkError) setLinkError('');
                }}
                placeholder="https://myflowspace.pages.dev"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
              />
              {linkError && (
                <p role="alert" className="text-xs font-medium text-slate-700 mt-1.5">
                  {linkError}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="chat-link-label" className="block text-xs font-semibold text-slate-600 mb-1">
                Label (optional)
              </label>
              <input
                id="chat-link-label"
                type="text"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder="Project specification"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#435DF9] text-white text-sm font-semibold"
            >
              Send Link
            </button>
          </form>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Contact / Community Info Drawer */}
      {infoOpen && (
        <ModalPortal>
          <div className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex justify-end touch-none animate-overlay-in">
            <button
              type="button"
              aria-label="Close info panel"
              onClick={() => setInfoOpen(false)}
              className="flex-1"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${
                thread.type === 'direct' && otherMember ? otherMember.name : thread.name
              } Info`}
              className="w-full sm:w-[384px] shrink-0 bg-white border-l border-slate-200/80 h-full shadow-2xl flex flex-col overflow-hidden touch-auto overscroll-contain animate-slide-left"
            >
            {/* Fixed Top Bar */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {thread.type === 'community' ? 'Community Info' : 'Contact Info'}
              </h3>
              <button
                type="button"
                aria-label="Close info"
                onClick={() => setInfoOpen(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Fixed Identity Header (Never shifts or resizes when Members toggles) */}
            <div className="px-6 py-6 text-center border-b border-slate-100 shrink-0">
              <Avatar
                src={
                  thread.type === 'direct' && otherMember
                    ? otherMember.photoUrl
                    : thread.photoUrl
                }
                name={
                  thread.type === 'direct' && otherMember
                    ? otherMember.name
                    : thread.name
                }
                size="xl"
                className="mx-auto"
              />
              <h4 className="text-lg font-bold text-slate-900 mt-3">
                {thread.type === 'direct' && otherMember ? otherMember.name : thread.name}
              </h4>
              {thread.type === 'community' ? (
                editingDesc ? (
                  <div className="mt-2.5 max-w-[300px] mx-auto space-y-2">
                    <textarea
                      rows={3}
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      placeholder="Describe this community..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 resize-none text-left"
                    />
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={descSaving}
                        onClick={() => setEditingDesc(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={descSaving}
                        onClick={async () => {
                          if (!onUpdateCommunityDescription) return;
                          setDescSaving(true);
                          const res = await onUpdateCommunityDescription(thread.id, descDraft);
                          setDescSaving(false);
                          if (res.ok) {
                            setEditingDesc(false);
                            setAdminFeedback('Community description updated.');
                            setTimeout(() => setAdminFeedback(''), 3000);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#435DF9] text-white text-[11px] font-semibold disabled:opacity-60"
                      >
                        {descSaving ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1.5 flex flex-col items-center gap-1">
                    <p
                      data-testid="community-description"
                      className="text-xs text-slate-500 leading-relaxed max-w-[300px] mx-auto"
                    >
                      {thread.description || 'Flow Workspace collaboration group'}
                    </p>
                    {isCurrentUserAdmin && onUpdateCommunityDescription && (
                      <button
                        type="button"
                        onClick={() => {
                          setDescDraft(thread.description || '');
                          setEditingDesc(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#435DF9] hover:underline"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit description</span>
                      </button>
                    )}
                  </div>
                )
              ) : (
                <p
                  data-testid="community-description"
                  className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-[300px] mx-auto"
                >
                  {formatLastSeenLabel(otherMember || undefined)}
                </p>
              )}
            </div>

            {/* Independently Scrolling Lower Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5">
              {thread.type === 'direct' ? (
                <div className="space-y-3 text-sm">
                  <div className="p-3.5 rounded-2xl bg-slate-50 flex items-center gap-3">
                    <Phone className="w-4 h-4 text-[#435DF9] shrink-0" />
                    <div>
                      <p className="text-[11px] text-slate-400">Phone Number</p>
                      <p className="font-semibold text-slate-900 tabular-nums">
                        {matchingContact?.phone || otherMember?.phone || 'Not shared'}
                      </p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 flex items-center gap-3">
                    <Mail className="w-4 h-4 text-[#435DF9] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-400">Email</p>
                      <p className="font-semibold text-slate-900 truncate">
                        {matchingContact?.email || otherMember?.email || 'Private'}
                      </p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 flex items-center gap-3">
                    <Building2 className="w-4 h-4 text-[#435DF9] shrink-0" />
                    <div>
                      <p className="text-[11px] text-slate-400">Company &amp; Division</p>
                      <p className="font-semibold text-slate-900">
                        {matchingContact?.company || otherMember?.company || '—'} ·{' '}
                        {matchingContact?.division || otherMember?.division || '—'}
                      </p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 flex items-center gap-3">
                    <Shield className="w-4 h-4 text-[#435DF9] shrink-0" />
                    <div>
                      <p className="text-[11px] text-slate-400">Role</p>
                      <p className="font-semibold text-slate-900">
                        {matchingContact?.jobTitle || otherMember?.jobTitle || 'Team Member'}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* Members Toggle Row + Admin (+) Add Member Button */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={membersExpanded}
                      onClick={() => setMembersExpanded((v) => !v)}
                      className="flex-1 min-h-[48px] px-4 py-3 rounded-2xl bg-[#EEF1FF] text-[#435DF9] text-sm font-bold flex items-center justify-between"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        <span>Members ({communityMembers.length})</span>
                      </span>
                      <span className="text-xs">{membersExpanded ? 'Close' : 'View'}</span>
                    </button>

                    {isCurrentUserAdmin && (
                      <button
                        type="button"
                        aria-label="Add community member"
                        onClick={() => {
                          setMembersExpanded(true);
                          setAddMemberOpen((v) => !v);
                        }}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                          addMemberOpen
                            ? 'bg-[#435DF9] text-white'
                            : 'bg-[#EEF1FF] text-[#435DF9] hover:bg-[#435DF9] hover:text-white'
                        }`}
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    )}
                  </div>

                  {adminFeedback && (
                    <p className="text-xs font-medium text-[#435DF9] bg-[#EEF1FF] px-3 py-2 rounded-xl animate-slide-down">
                      {adminFeedback}
                    </p>
                  )}

                  {/* Admin Inline Add Member Panel */}
                  {isCurrentUserAdmin && addMemberOpen && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5 animate-slide-down">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-slate-800">Add Member</p>
                        <button
                          type="button"
                          aria-label="Close add member picker"
                          onClick={() => setAddMemberOpen(false)}
                          className="w-6 h-6 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={addMemberQuery}
                          onChange={(e) => setAddMemberQuery(e.target.value)}
                          placeholder="Search app members..."
                          className="w-full h-9 pl-8 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-900"
                        />
                      </div>
                      {addableMembers.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-2">
                          All directory members are active in this community.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto">
                          {addableMembers.map((candidate) => {
                            const wasLeft = leftMemberIds.includes(candidate.uid);
                            return (
                              <div
                                key={candidate.uid}
                                className="p-2 rounded-xl bg-white border border-slate-200/70 flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Avatar src={candidate.photoUrl} name={candidate.name} size="xs" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 truncate">
                                      {candidate.name}
                                    </p>
                                    <p className="text-[10px] text-slate-500 truncate">
                                      {candidate.division}
                                      {wasLeft ? ' · Leave' : ''}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleAddMemberClick(candidate)}
                                  className="px-3 py-1.5 rounded-full bg-[#111827] hover:bg-[#435DF9] text-white text-[11px] font-semibold shrink-0 transition-colors"
                                >
                                  {wasLeft ? 'Re-add' : 'Add'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Members List */}
                  {membersExpanded && (
                    <div className="space-y-2 animate-slide-down">
                      {communityMembers.map((member) => {
                        const isLeft = leftMemberIds.includes(member.uid);
                        const isAdmin = !isLeft && thread.adminIds.includes(member.uid);
                        const isSelf = member.uid === currentUid;
                        const canLongPress = isCurrentUserAdmin && !isSelf && !isLeft;

                        return (
                          <div
                            key={member.uid}
                            onMouseDown={() => {
                              if (canLongPress) {
                                memberLongPressRef.current = window.setTimeout(
                                  () => setMemberActionTarget(member),
                                  450
                                );
                              }
                            }}
                            onMouseUp={() => {
                              if (memberLongPressRef.current) {
                                window.clearTimeout(memberLongPressRef.current);
                              }
                            }}
                            onMouseLeave={() => {
                              if (memberLongPressRef.current) {
                                window.clearTimeout(memberLongPressRef.current);
                              }
                            }}
                            onTouchStart={() => {
                              if (canLongPress) {
                                memberLongPressRef.current = window.setTimeout(
                                  () => setMemberActionTarget(member),
                                  450
                                );
                              }
                            }}
                            onTouchEnd={() => {
                              if (memberLongPressRef.current) {
                                window.clearTimeout(memberLongPressRef.current);
                              }
                            }}
                            onContextMenu={(e) => {
                              if (canLongPress) {
                                e.preventDefault();
                                setMemberActionTarget(member);
                              }
                            }}
                            className={`p-3 rounded-2xl border flex items-center gap-2.5 ${
                              isLeft
                                ? 'bg-slate-50/60 border-slate-200/50 opacity-75'
                                : 'bg-slate-50 border-slate-200/70'
                            }`}
                          >
                            <Avatar src={member.photoUrl} name={member.name} size="sm" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {member.name} {isSelf ? '(You)' : ''}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {member.division} · {isLeft ? 'Leave' : isAdmin ? 'Admin' : 'Member'}
                              </p>
                            </div>
                            {isLeft && (
                              <span className="px-2.5 py-1 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold shrink-0">
                                Leave
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Leave the Community Action */}
                  <div className="pt-3 border-t border-slate-100">
                    {hasCurrentUserLeft ? (
                      <div className="w-full py-3 px-4 rounded-2xl bg-slate-100 text-slate-500 text-xs font-semibold text-center">
                        Status: Leave
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleLeaveClick()}
                        className="w-full min-h-[46px] px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        <LogOut className="w-4 h-4 text-slate-600" />
                        <span>Leave the Community</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Admin Member Management Sheet */}
      {memberActionTarget && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-[60] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setMemberActionTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xl space-y-2 touch-auto overscroll-contain animate-sheet-up"
            >
            <div className="px-2 pb-2 border-b border-slate-100 flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900 truncate">{memberActionTarget.name}</p>
              <button
                type="button"
                aria-label="Close member options"
                onClick={() => setMemberActionTarget(null)}
                className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runMemberAction('make_admin')}
              className="w-full min-h-[44px] px-3.5 rounded-xl hover:bg-[#EEF1FF] text-[#435DF9] text-sm font-semibold flex items-center gap-2.5"
            >
              <Crown className="w-4 h-4" />
              <span>Make Admin</span>
            </button>
            <button
              type="button"
              onClick={() => void runMemberAction('make_member')}
              className="w-full min-h-[44px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-700 text-sm font-semibold flex items-center gap-2.5"
            >
              <Users className="w-4 h-4" />
              <span>Make Member</span>
            </button>
            <button
              type="button"
              onClick={() => void runMemberAction('kick')}
              className="w-full min-h-[44px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-700 text-sm font-semibold flex items-center gap-2.5"
            >
              <UserMinus className="w-4 h-4 text-slate-500" />
              <span>Kick Out</span>
            </button>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Fullscreen Photo Preview — Tap anywhere to exit (NO X button) */}
      {lightboxImage && (
        <ModalPortal>
          <div
            data-testid="photo-preview-overlay"
            className="fixed inset-0 h-[100dvh] z-[70] bg-white/88 backdrop-blur-md flex flex-col items-center justify-center p-5 cursor-pointer touch-none animate-overlay-in"
            onClick={() => setLightboxImage(null)}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[78dvh] rounded-3xl object-contain shadow-2xl animate-sheet-up"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                downloadImageInOriginalFormat({
                  srcUrl: lightboxImage.url,
                  fileName: lightboxImage.name,
                  originalMimeType: lightboxImage.originalMimeType,
                  originalWidth: lightboxImage.originalWidth,
                  originalHeight: lightboxImage.originalHeight,
                });
              }}
              className="mt-4 px-4 py-2 rounded-full bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold shadow-md inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#435DF9]" />
              <span>Download Original</span>
            </button>
          </div>
        </ModalPortal>
      )}
      {/* Message Long-Press Action Sheet (Edit within 1 minute) */}
      {messageMenuTarget && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-[65] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setMessageMenuTarget(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Message options"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xl space-y-2 touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="px-2 pb-2 border-b border-slate-100 flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900 truncate">Message Options</p>
                <button
                  type="button"
                  aria-label="Close message options"
                  onClick={() => setMessageMenuTarget(null)}
                  className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {canEditChatMessage(messageMenuTarget, currentUid) && onEditMessage ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMessage(messageMenuTarget);
                    setEditingMessageText(messageMenuTarget.text);
                    setEditMessageError('');
                    setMessageMenuTarget(null);
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-3"
                >
                  <Pencil className="w-4 h-4 text-[#435DF9]" />
                  <span>Edit Message</span>
                </button>
              ) : (
                <p className="px-2 py-2 text-xs text-slate-500 leading-relaxed">
                  Messages can only be edited within 1 minute after sending.
                </p>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Edit Message Modal */}
      {editingMessage && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-[68] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setEditingMessage(null)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onEditMessage) return;
                const res = await onEditMessage(thread.id, editingMessage.id, editingMessageText);
                if (!res.ok) {
                  setEditMessageError(res.error || 'Could not edit message.');
                  return;
                }
                setEditingMessage(null);
              }}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl p-5 shadow-2xl space-y-3.5 touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">Edit Message</h4>
                <button
                  type="button"
                  aria-label="Cancel edit"
                  onClick={() => setEditingMessage(null)}
                  className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {editMessageError && (
                <p className="text-xs font-medium text-slate-700 bg-slate-100 px-3 py-2 rounded-xl">
                  {editMessageError}
                </p>
              )}
              <textarea
                rows={3}
                value={editingMessageText}
                onChange={(e) => setEditingMessageText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-900 resize-none focus:bg-white focus:border-[#435DF9]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMessage(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!editingMessageText.trim()}
                  className="px-4 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
