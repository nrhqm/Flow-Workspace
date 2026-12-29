import React, { useMemo, useState } from 'react';
import { Check, Search, Share2, X } from 'lucide-react';
import type { DirectoryMember, WorkspaceTask } from '../types/workspace';
import { FIELD_LIMITS } from '../utils/workspaceLogic';
import { Avatar } from './Avatar';
import { ModalPortal } from './ModalPortal';

interface ShareTaskModalProps {
  task: WorkspaceTask;
  currentUid: string;
  directory: DirectoryMember[];
  connectedUids: string[];
  onClose: () => void;
  onSaveMembers: (taskId: string, nextMemberIds: string[]) => Promise<void>;
}

export const ShareTaskModal: React.FC<ShareTaskModalProps> = ({
  task,
  currentUid,
  directory,
  connectedUids,
  onClose,
  onSaveMembers,
}) => {
  const [queryText, setQueryText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    Array.from(new Set([task.creatorId, currentUid, ...task.memberIds]))
  );
  const [saving, setSaving] = useState(false);

  const connectedContacts = useMemo(() => {
    const allowed = new Set(connectedUids);
    return directory
      .filter((m) => m.uid !== currentUid && allowed.has(m.uid))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [directory, connectedUids, currentUid]);

  const filteredContacts = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return connectedContacts;
    return connectedContacts.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q) ||
        m.company.toLowerCase().includes(q)
    );
  }, [connectedContacts, queryText]);

  const toggleContact = (uid: string) => {
    if (uid === task.creatorId || uid === currentUid) return;
    setSelectedIds((prev) => {
      if (prev.includes(uid)) {
        return prev.filter((id) => id !== uid);
      }
      if (prev.length >= FIELD_LIMITS.MAX_TASK_MEMBERS) {
        return prev;
      }
      return [...prev, uid];
    });
  };

  const handleConfirmShare = async () => {
    setSaving(true);
    try {
      await onSaveMembers(task.id, selectedIds);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const sharedCount = selectedIds.filter((id) => id !== task.creatorId).length;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 h-[100dvh] z-[60] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Share ${task.title}`}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-full sm:max-w-md bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] shadow-2xl p-6 space-y-4 touch-auto overscroll-contain animate-sheet-up"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#435DF9]">
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share Schedule &amp; Task</span>
              </div>
              <h2 className="text-base font-bold text-slate-900 mt-0.5 truncate">{task.title}</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Shared contacts can view and contribute in Activity Log &amp; Today&apos;s Task.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close share modal"
              onClick={onClose}
              className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search connected contacts..."
              className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#435DF9]"
            />
          </div>

          {/* 5-row visible scrollable list of connected contacts */}
          <div className="max-h-[276px] overflow-y-auto space-y-1 pr-0.5">
            {connectedContacts.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6 px-3">
                No connected contacts yet. Add &amp; connect with teammates in Messages first.
              </p>
            ) : filteredContacts.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6 px-3">
                No matching connected contacts found.
              </p>
            ) : (
              filteredContacts.map((member) => {
                const isSelected = selectedIds.includes(member.uid);
                return (
                  <button
                    key={member.uid}
                    type="button"
                    onClick={() => toggleContact(member.uid)}
                    className={`w-full h-[52px] px-3 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors shrink-0 ${
                      isSelected
                        ? 'bg-[#EEF1FF] border border-[#435DF9]/30'
                        : 'bg-slate-50 hover:bg-slate-100 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={member.photoUrl} name={member.name} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{member.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{member.division}</p>
                      </div>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-[#435DF9] text-white'
                          : 'border border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || connectedContacts.length === 0}
              onClick={() => void handleConfirmShare()}
              className="min-h-[44px] px-5 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs font-semibold shadow-sm disabled:opacity-50"
            >
              {saving ? 'Sharing...' : `Share${sharedCount > 0 ? ` (${sharedCount})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
