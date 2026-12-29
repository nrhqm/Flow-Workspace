import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  MapPin,
  Paperclip,
  PauseCircle,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { DirectoryMember, TaskNote, TaskStatus, WorkspaceTask } from '../types/workspace';
import { canDeleteTask, getStatusLabel } from '../utils/workspaceLogic';
import { sanitizeSafeExternalUrl, validateAndSanitizeUpload } from '../utils/security';
import { convertImageFileToWebp, downloadDocumentBlob, downloadImageInOriginalFormat } from '../utils/mediaUtils';
import { Avatar } from './Avatar';
import { ModalPortal } from './ModalPortal';

interface TaskDetailModalProps {
  task: WorkspaceTask;
  currentUid: string;
  currentUserName: string;
  notes: TaskNote[];
  directory: DirectoryMember[];
  onClose: () => void;
  onUpdateStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onAddNote: (payload: {
    taskId: string;
    content: string;
    proofType: 'none' | 'photo' | 'document';
    proofName?: string;
    proofUrl?: string;
  }) => Promise<void>;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task,
  currentUid,
  notes,
  directory,
  onClose,
  onUpdateStatus,
  onDeleteTask,
  onAddNote,
}) => {
  const [noteText, setNoteText] = useState('');
  const [proofType, setProofType] = useState<'none' | 'photo' | 'document'>('none');
  const [proofName, setProofName] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [proofNotice, setProofNotice] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; name: string } | null>(null);

  const memberMap = new Map(directory.map((m) => [m.uid, m]));
  const assignedMembers = task.memberIds
    .map((uid) => memberMap.get(uid))
    .filter((m): m is DirectoryMember => Boolean(m));
  const creator = memberMap.get(task.creatorId);
  const deletable = canDeleteTask(task, currentUid);

  const handleProofFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofNotice('');

    const guard = await validateAndSanitizeUpload(file, 'proof');
    if (!guard.ok) {
      setProofNotice(guard.error || 'Selected file was blocked for security reasons.');
      e.target.value = '';
      return;
    }

    if (guard.detectedKind === 'image') {
      try {
        const webp = await convertImageFileToWebp(file);
        setProofType('photo');
        setProofName(guard.sanitizedName);
        setProofUrl(webp.webpDataUrl);
      } catch {
        setProofNotice('Unable to decode this image file. Please select a valid JPG, PNG, or WebP.');
      }
    } else {
      if (file.size > 200 * 1024) {
        setProofNotice('Document proof must be 200 KB or less.');
        e.target.value = '';
        return;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error('Failed to read file.'));
          reader.readAsDataURL(file);
        });
        setProofType('document');
        setProofName(guard.sanitizedName);
        setProofUrl(dataUrl);
      } catch {
        setProofNotice('Unable to read this document file.');
      }
    }
    e.target.value = '';
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() && proofType === 'none') return;
    setSubmitting(true);
    try {
      await onAddNote({
        taskId: task.id,
        content: noteText.trim() || `Attached proof of work: ${proofName}`,
        proofType,
        proofName: proofName || undefined,
        proofUrl: proofUrl || undefined,
      });
      setNoteText('');
      setProofType('none');
      setProofName('');
      setProofUrl('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Task details ${task.title}`}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-full sm:max-w-xl bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden touch-auto overscroll-contain animate-sheet-up"
        >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="truncate">{task.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#435DF9] truncate">{task.division}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-700">{getStatusLabel(task.status)}</span>
            </div>
            <h2
              className={`text-lg font-bold text-slate-900 mt-1 break-words ${
                task.status === 'done' ? 'line-through text-slate-400' : ''
              }`}
            >
              {task.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close task details"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-5 space-y-6">
          {/* Quick Status Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateStatus(task.id, task.status === 'done' ? 'open' : 'done')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                task.status === 'done'
                  ? 'bg-[#435DF9] text-white'
                  : 'bg-[#EEF1FF] text-[#435DF9] hover:bg-[#435DF9] hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{task.status === 'done' ? 'Mark Open' : 'Mark Done'}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateStatus(task.id, task.status === 'on_hold' ? 'open' : 'on_hold')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                task.status === 'on_hold'
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <PauseCircle className="w-4 h-4" />
              <span>{task.status === 'on_hold' ? 'Resume Task' : 'On Hold'}</span>
            </button>
            {deletable ? (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteTask(task.id);
                  onClose();
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 ml-auto transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            ) : (
              <span className="text-[11px] text-slate-400 ml-auto">
                Created by {creator?.name || 'Task Creator'}
              </span>
            )}
          </div>

          {/* Meta Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 bg-[#F7F8FC] rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#435DF9] shrink-0" />
              <span className="tabular-nums">{task.date}</span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#435DF9] shrink-0" />
              <span className="tabular-nums">
                {task.startTime} – {task.endTime}
              </span>
            </div>
            {task.location && (
              <div className="flex items-center gap-2 sm:col-span-2">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{task.location}</span>
              </div>
            )}
            <div className="sm:col-span-2 text-slate-500">
              Deadline:{' '}
              <span className="font-semibold text-slate-800 tabular-nums">
                {task.deadline ? task.deadline.replace('T', ', ') : 'No deadline'}
              </span>
            </div>
          </div>

          {task.description && (
            <div>
              <h3 className="text-xs font-bold text-slate-500 mb-1.5">Description</h3>
              <p className="text-sm text-slate-700 leading-relaxed">{task.description}</p>
            </div>
          )}

          {/* Assigned Members */}
          <div>
            <h3 className="text-xs font-bold text-slate-500 mb-2">Assigned Members</h3>
            <div className="flex flex-wrap gap-2">
              {assignedMembers.map((m) => (
                <div
                  key={m.uid}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/70"
                >
                  <Avatar src={m.photoUrl} name={m.name} size="xs" />
                  <span className="text-xs font-medium text-slate-800">{m.name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Attachments */}
          {task.attachments.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-slate-500 mb-2">Attachments</h3>
              <div className="space-y-2">
                {task.attachments.map((att) => {
                  const isPhotoPreviewable =
                    att.type === 'image' && att.url.startsWith('data:image/');
                  return (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isPhotoPreviewable) {
                          setPreviewPhoto({ url: att.url, name: att.name });
                        } else if (att.type !== 'link') {
                          downloadDocumentBlob(att.name, att.url);
                        }
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      {att.type === 'excel' ? (
                        <FileSpreadsheet className="w-4 h-4 text-slate-600 shrink-0" />
                      ) : att.type === 'image' ? (
                        isPhotoPreviewable ? (
                          <img
                            src={att.url}
                            alt={att.name}
                            className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-[#435DF9] shrink-0" />
                        )
                      ) : att.type === 'link' ? (
                        <Link2 className="w-4 h-4 text-[#435DF9] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#435DF9] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{att.name}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">{att.sizeLabel}</p>
                      </div>
                    </button>
                    {att.type === 'link' ? (
                      (() => {
                        const safeHref = sanitizeSafeExternalUrl(att.url);
                        return safeHref ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 rounded-xl hover:bg-white text-[#435DF9]"
                            aria-label={`Open link ${att.name}`}
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400 px-2">Blocked</span>
                        );
                      })()
                    ) : isPhotoPreviewable ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewPhoto({ url: att.url, name: att.name })}
                          className="text-xs font-semibold text-[#435DF9] px-2 py-1 rounded-lg hover:bg-white"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          aria-label={`Download ${att.name}`}
                          onClick={() =>
                            void downloadImageInOriginalFormat({
                              srcUrl: att.url,
                              fileName: att.name,
                            })
                          }
                          className="p-2 rounded-xl hover:bg-white text-slate-600"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Download ${att.name}`}
                        onClick={() => downloadDocumentBlob(att.name, att.url)}
                        className="p-2 rounded-xl hover:bg-white text-slate-600 shrink-0"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Footnotes & Proof of Work */}
          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Notes &amp; Proof of Work</h3>

            <div className="space-y-3">
              {notes.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-2">
                  No notes or work proofs attached yet.
                </p>
              ) : (
                notes.map((note) => (
                  <div
                    key={note.id}
                    className="p-3.5 rounded-2xl bg-[#F7F8FC] border border-slate-200/70 space-y-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">{note.authorName}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {new Date(note.createdAt).toLocaleTimeString('en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words">{note.content}</p>
                    {note.proofType === 'photo' && note.proofUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            url: note.proofUrl || '',
                            name: note.proofName || 'work-proof.jpg',
                          })
                        }
                        className="block rounded-xl overflow-hidden border border-slate-200 max-w-[200px]"
                      >
                        <img
                          src={note.proofUrl}
                          alt={note.proofName || 'Photo proof'}
                          referrerPolicy="no-referrer"
                          className="w-full h-28 object-cover"
                        />
                        <span className="block px-2.5 py-1.5 text-[11px] text-slate-600 bg-white truncate">
                          {note.proofName || 'Photo proof'}
                        </span>
                      </button>
                    )}
                    {note.proofType === 'document' && note.proofName && (
                      <button
                        type="button"
                        onClick={() => downloadDocumentBlob(note.proofName!, note.proofUrl || '')}
                        className="max-w-full inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:border-[#435DF9]"
                      >
                        <FileText className="w-4 h-4 text-[#435DF9] shrink-0" />
                        <span className="truncate">{note.proofName}</span>
                        <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Fixed Bottom Note & Proof Composer — locked within modal width with safe-area padding */}
        <form
          onSubmit={handleSubmitNote}
          className="w-full min-w-0 shrink-0 bg-white border-t border-slate-100 px-4 sm:px-6 pt-3 pb-[max(1rem,calc(env(safe-area-inset-bottom)+0.5rem))] space-y-2.5"
        >
          {proofName && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#EEF1FF] text-xs text-[#435DF9] min-w-0">
              <span className="truncate font-medium min-w-0">
                Proof ({proofType === 'photo' ? 'Photo' : 'Document'}): {proofName}
              </span>
              <button
                type="button"
                onClick={() => {
                  setProofType('none');
                  setProofName('');
                  setProofUrl('');
                }}
                className="p-0.5 shrink-0"
                aria-label="Remove attached proof"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {proofNotice && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700"
            >
              {proofNotice}
            </div>
          )}

          <div className="flex items-center gap-2 w-full min-w-0">
            <label
              aria-label="Attach photo or document proof"
              className="h-11 w-11 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,.pdf,.xls,.xlsx,.csv"
                onChange={handleProofFile}
                className="hidden"
              />
            </label>
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add a note or progress update..."
              className="flex-1 min-w-0 w-0 h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#435DF9]"
            />
            <button
              type="submit"
              disabled={submitting || (!noteText.trim() && proofType === 'none')}
              aria-label="Send note"
              className="h-11 w-11 rounded-xl bg-[#435DF9] hover:bg-[#3249D6] text-white flex items-center justify-center disabled:opacity-50 shrink-0 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>

      {/* White Frosted Photo Preview — Tap background to exit + Download button */}
      {previewPhoto && (
        <ModalPortal>
          <div
            data-testid="photo-preview-overlay"
            className="fixed inset-0 h-[100dvh] z-[60] bg-white/88 backdrop-blur-md flex flex-col items-center justify-center p-5 gap-4 cursor-pointer touch-none animate-overlay-in"
            onClick={() => setPreviewPhoto(null)}
          >
            <img
              src={previewPhoto.url}
              alt={previewPhoto.name}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[78dvh] rounded-3xl object-contain shadow-2xl animate-sheet-up cursor-default"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void downloadImageInOriginalFormat({
                  srcUrl: previewPhoto.url,
                  fileName: previewPhoto.name,
                });
              }}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs font-bold shadow-lg inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Photo</span>
            </button>
          </div>
        </ModalPortal>
      )}
      </div>
    </ModalPortal>
  );
};
