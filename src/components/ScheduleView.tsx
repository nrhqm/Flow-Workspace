import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { DirectoryMember, TaskAttachment, TaskDraftInput, UserProfile, WorkspaceTask } from '../types/workspace';
import {
  buildDateRangeStrip,
  buildMonthGrid,
  formatFileSize,
  makeId,
  MONTH_NAMES,
  normalizeUrl,
  removeDivision,
  validateTaskForm,
  WEEKDAYS,
} from '../utils/workspaceLogic';
import { validateAndSanitizeUpload } from '../utils/security';
import { convertImageFileToWebp } from '../utils/mediaUtils';
import { Avatar, AvatarStack } from './Avatar';
import { CustomDateTimePicker, CustomSelectDropdown, CustomTimePicker } from './CustomPickers';
import { ModalPortal } from './ModalPortal';
import { ShareTaskModal } from './ShareTaskModal';

interface ScheduleViewProps {
  profile: UserProfile;
  selectedDate: string;
  onSelectDate: (isoDate: string) => void;
  tasks: WorkspaceTask[];
  directory: DirectoryMember[];
  connectedUids?: string[];
  divisions: string[];
  onAddDivision: (division: string) => void;
  onDeleteDivision: (division: string) => void;
  onCreateTask: (taskData: {
    title: string;
    category: string;
    description: string;
    division: string;
    date: string;
    startTime: string;
    endTime: string;
    deadline: string;
    memberIds: string[];
    attachments: TaskAttachment[];
  }) => Promise<void>;
  onOpenTaskDetail: (task: WorkspaceTask) => void;
  onShareTask?: (taskId: string, nextMemberIds: string[]) => Promise<void>;
  onOpenNav: () => void;
  onOpenProfile: () => void;
  externalOpenNewSchedule?: boolean;
  onExternalOpenNewScheduleHandled?: () => void;
  registerOverlayBackHandler?: (handler: (() => boolean) | null) => void;
}

const HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];

const DEFAULT_CATEGORIES = [
  'Meetings',
  'Design meeting',
  'Development',
  'Company meeting',
  'Mentoring',
  'Operations',
];

const CUSTOM_CATEGORIES_KEY = 'flow_custom_categories_v1';

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  profile,
  selectedDate,
  onSelectDate,
  tasks,
  directory,
  connectedUids = [],
  divisions,
  onAddDivision,
  onDeleteDivision,
  onCreateTask,
  onOpenTaskDetail,
  onShareTask,
  onOpenNav,
  onOpenProfile,
  externalOpenNewSchedule,
  onExternalOpenNewScheduleHandled,
  registerOverlayBackHandler,
}) => {
  const [wizardStep, setWizardStep] = useState<'closed' | 'calendar' | 'details' | 'planning'>('closed');

  const [yInit, mInit] = selectedDate.split('-').map(Number);
  const [calYear, setCalYear] = useState(yInit || 2026);
  const [calMonth, setCalMonth] = useState((mInit || 1) - 1);

  const [draft, setDraft] = useState<TaskDraftInput>({
    date: selectedDate,
    startTime: '09:00',
    endTime: '10:00',
    category: 'Meetings',
    title: '',
    description: '',
    attachments: [],
  });
  const [linkInput, setLinkInput] = useState('');
  const [showLinkAdder, setShowLinkAdder] = useState(false);
  const [savedCategories, setSavedCategories] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`${CUSTOM_CATEGORIES_KEY}:${profile.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 20);
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const categorySuggestions = useMemo(() => {
    const merged = new Set<string>(DEFAULT_CATEGORIES);
    for (const c of savedCategories) {
      const trimmed = c.trim();
      if (trimmed) merged.add(trimmed);
    }
    for (const t of tasks) {
      const trimmed = t.category?.trim();
      if (trimmed && merged.size < 20) merged.add(trimmed);
    }
    return Array.from(merged);
  }, [savedCategories, tasks]);

  // Planning step state
  const [selectedDivision, setSelectedDivision] = useState(
    divisions[0] || profile.division || 'General'
  );
  const [divisionDeleteMode, setDivisionDeleteMode] = useState(false);
  const divisionLongPressTimerRef = useRef<number | null>(null);
  const divisionDidLongPressRef = useRef(false);
  const [customDivOpen, setCustomDivOpen] = useState(false);
  const [customDivName, setCustomDivName] = useState('');
  const [assignedMemberIds, setAssignedMemberIds] = useState<string[]>([profile.uid]);
  const [memberSearchOpen, setMemberSearchOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [deadline, setDeadline] = useState('');
  const [noDeadline, setNoDeadline] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [attachmentNotice, setAttachmentNotice] = useState('');
  const [saving, setSaving] = useState(false);

  // Long-press action sheet & Share modal on schedule cards
  const [cardActionTask, setCardActionTask] = useState<WorkspaceTask | null>(null);
  const [shareModalTask, setShareModalTask] = useState<WorkspaceTask | null>(null);
  const cardLongPressTimerRef = useRef<number | null>(null);
  const cardDidLongPressRef = useRef(false);

  const startCardLongPress = (task: WorkspaceTask) => {
    cardDidLongPressRef.current = false;
    if (cardLongPressTimerRef.current) window.clearTimeout(cardLongPressTimerRef.current);
    cardLongPressTimerRef.current = window.setTimeout(() => {
      cardDidLongPressRef.current = true;
      setCardActionTask(task);
    }, 450);
  };

  const cancelCardLongPress = () => {
    if (cardLongPressTimerRef.current) {
      window.clearTimeout(cardLongPressTimerRef.current);
      cardLongPressTimerRef.current = null;
    }
  };

  // Smooth horizontal drag/swipe on the date strip
  const stripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const scrollableDays = useMemo(() => buildDateRangeStrip(selectedDate, 14, 14), [selectedDate]);
  const monthGrid = useMemo(() => buildMonthGrid(calYear, calMonth), [calYear, calMonth]);

  const currentMonthIndex = useMemo(() => {
    const [, m] = selectedDate.split('-').map(Number);
    return (m || 1) - 1;
  }, [selectedDate]);

  const monthOptions = useMemo(
    () => MONTH_NAMES.map((label, idx) => ({ value: String(idx), label })),
    []
  );

  // Register Android back button handler for active wizard steps & share sheet
  useEffect(() => {
    if (!registerOverlayBackHandler) return;
    if (wizardStep === 'closed' && !cardActionTask && !shareModalTask) {
      registerOverlayBackHandler(null);
      return;
    }
    registerOverlayBackHandler(() => {
      if (shareModalTask) {
        setShareModalTask(null);
        return true;
      }
      if (cardActionTask) {
        setCardActionTask(null);
        return true;
      }
      if (wizardStep === 'planning') {
        setWizardStep('details');
        return true;
      }
      if (wizardStep === 'details') {
        setWizardStep('calendar');
        return true;
      }
      setWizardStep('closed');
      return true;
    });
    return () => registerOverlayBackHandler(null);
  }, [wizardStep, cardActionTask, shareModalTask, registerOverlayBackHandler]);

  // Center the active date pill in the horizontal strip whenever selectedDate changes
  useEffect(() => {
    const container = stripRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLElement>('[data-selected="true"]');
    if (activeBtn) {
      const targetLeft =
        activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
      container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [selectedDate]);

  const dayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.date === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [tasks, selectedDate]
  );

  const memberMap = useMemo(() => {
    const map = new Map<string, DirectoryMember>();
    for (const m of directory) map.set(m.uid, m);
    return map;
  }, [directory]);

  const openAddWizard = () => {
    const [yr, mo] = selectedDate.split('-').map(Number);
    setCalYear(yr || 2026);
    setCalMonth((mo || 1) - 1);
    setDraft({
      date: selectedDate,
      startTime: '09:00',
      endTime: '10:00',
      category: 'Meetings',
      title: '',
      description: '',
      attachments: [],
    });
    setSelectedDivision(divisions[0] || profile.division || 'General');
    setDivisionDeleteMode(false);
    setAssignedMemberIds([profile.uid]);
    setDeadline(`${selectedDate}T17:00`);
    setNoDeadline(false);
    setShowLinkAdder(false);
    setLinkInput('');
    setFormErrors({});
    setWizardStep('calendar');
  };

  useEffect(() => {
    if (!externalOpenNewSchedule) return;
    openAddWizard();
    onExternalOpenNewScheduleHandled?.();
  }, [externalOpenNewSchedule]);

  const handleShiftDay = (deltaDays: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
    onSelectDate(
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`
    );
  };

  const handleSelectMonthFromDropdown = (monthValue: string) => {
    const monthIdx = Number(monthValue);
    const [y, , d] = selectedDate.split('-').map(Number);
    const maxDay = new Date(y, monthIdx + 1, 0).getDate();
    const clampedDay = Math.min(d || 1, maxDay);
    onSelectDate(
      `${y}-${String(monthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
    );
  };

  const handleFileAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachmentNotice('');

    const guard = await validateAndSanitizeUpload(file, 'task_attachment');
    if (!guard.ok) {
      setAttachmentNotice(guard.error || 'File blocked by security scanner.');
      e.target.value = '';
      return;
    }

    let attType: TaskAttachment['type'] = guard.detectedKind === 'image'
      ? 'image'
      : guard.detectedKind === 'excel'
        ? 'excel'
        : 'pdf';
    let url = '#file-attachment';
    let sizeLabel = formatFileSize(file.size);

    if (attType === 'image') {
      try {
        const converted = await convertImageFileToWebp(file);
        url = converted.webpDataUrl;
        sizeLabel = converted.sizeLabel;
      } catch {
        setAttachmentNotice('Unable to decode image safely.');
        e.target.value = '';
        return;
      }
    } else {
      if (file.size > 500 * 1024) {
        setAttachmentNotice('File size exceeds 500 KB limit for task attachments.');
        e.target.value = '';
        return;
      }
      try {
        url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error('Failed to read file.'));
          reader.readAsDataURL(file);
        });
      } catch {
        setAttachmentNotice('Unable to read file attachment.');
        e.target.value = '';
        return;
      }
    }

    setDraft((prev) => ({
      ...prev,
      attachments: [
        ...prev.attachments.slice(0, 9),
        {
          id: makeId('att'),
          name: guard.sanitizedName,
          type: attType,
          sizeLabel,
          url,
        },
      ],
    }));
    e.target.value = '';
  };

  const handleAddLinkAttachment = () => {
    const normalized = normalizeUrl(linkInput);
    if (!normalized) {
      setAttachmentNotice('Enter a valid http:// or https:// web URL.');
      return;
    }
    setAttachmentNotice('');
    setDraft((prev) => ({
      ...prev,
      attachments: [
        ...prev.attachments.slice(0, 9),
        {
          id: makeId('att'),
          name: linkInput.trim(),
          type: 'link',
          sizeLabel: 'Web',
          url: normalized,
        },
      ],
    }));
    setLinkInput('');
    setShowLinkAdder(false);
  };

  const handleContinueToPlanning = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTaskForm({
      title: draft.title,
      category: draft.category,
      division: selectedDivision,
      date: draft.date,
      startTime: draft.startTime,
      endTime: draft.endTime,
    });
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }
    const trimmedCat = draft.category.trim();
    if (
      trimmedCat &&
      !DEFAULT_CATEGORIES.some((c) => c.toLowerCase() === trimmedCat.toLowerCase()) &&
      !savedCategories.some((c) => c.toLowerCase() === trimmedCat.toLowerCase())
    ) {
      const nextSaved = [trimmedCat, ...savedCategories].slice(0, 20);
      setSavedCategories(nextSaved);
      try {
        localStorage.setItem(`${CUSTOM_CATEGORIES_KEY}:${profile.uid}`, JSON.stringify(nextSaved));
      } catch {
        // ignore storage errors
      }
    }
    setFormErrors({});
    setDeadline(`${draft.date}T17:00`);
    setWizardStep('planning');
  };

  const handleFinishPlanning = async () => {
    const check = validateTaskForm({
      title: draft.title,
      category: draft.category,
      division: selectedDivision,
      date: draft.date,
      startTime: draft.startTime,
      endTime: draft.endTime,
    });
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }
    setSaving(true);
    try {
      await onCreateTask({
        title: draft.title.trim(),
        category: draft.category.trim(),
        description: draft.description.trim(),
        division: selectedDivision,
        date: draft.date,
        startTime: draft.startTime,
        endTime: draft.endTime,
        deadline: noDeadline ? '' : deadline,
        memberIds: assignedMemberIds.includes(profile.uid)
          ? assignedMemberIds
          : [profile.uid, ...assignedMemberIds],
        attachments: draft.attachments,
      });
      onSelectDate(draft.date);
      setWizardStep('closed');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomDivision = () => {
    const clean = customDivName.trim().toUpperCase();
    if (!clean) return;
    onAddDivision(clean);
    setSelectedDivision(clean);
    setCustomDivName('');
    setCustomDivOpen(false);
  };

  const startDivisionLongPress = () => {
    divisionDidLongPressRef.current = false;
    if (divisionLongPressTimerRef.current) {
      window.clearTimeout(divisionLongPressTimerRef.current);
    }
    divisionLongPressTimerRef.current = window.setTimeout(() => {
      divisionDidLongPressRef.current = true;
      setDivisionDeleteMode(true);
    }, 450);
  };

  const cancelDivisionLongPress = () => {
    if (divisionLongPressTimerRef.current) {
      window.clearTimeout(divisionLongPressTimerRef.current);
      divisionLongPressTimerRef.current = null;
    }
  };

  const handleDeleteDivisionChip = (divName: string) => {
    if (divisions.length <= 1) return;
    const { nextDivisions, nextSelected } = removeDivision(divisions, divName, selectedDivision);
    onDeleteDivision(divName);
    setSelectedDivision(nextSelected);
    if (nextDivisions.length <= 1) {
      setDivisionDeleteMode(false);
    }
  };

  const toggleMember = (uid: string) => {
    if (uid === profile.uid) return;
    setAssignedMemberIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const connectedDirectory = useMemo(() => {
    const allowed = new Set<string>([profile.uid, ...connectedUids]);
    return directory
      .filter((m) => allowed.has(m.uid))
      .sort((a, b) => {
        if (a.uid === profile.uid) return -1;
        if (b.uid === profile.uid) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [directory, connectedUids, profile.uid]);

  const filteredDirectory = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return connectedDirectory;
    return connectedDirectory.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q) ||
        m.company.toLowerCase().includes(q)
    );
  }, [connectedDirectory, memberQuery]);

  const firstName = profile.name.trim().split(/\s+/)[0] || 'Team';

  return (
    <div className="flex-1 min-h-screen flex flex-col bg-[#F5F6FA]">
      {/* Header matching Screen 1 mockup */}
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 lg:px-8 pt-4 pb-5 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={onOpenNav}
              className="lg:hidden min-h-[42px] min-w-[42px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-xs sm:text-sm text-slate-400 font-medium">
              Welcome back, {firstName}!
            </p>
            <button
              type="button"
              aria-label="Open profile"
              onClick={onOpenProfile}
              className="min-h-[42px] min-w-[42px] flex items-center justify-end rounded-xl text-slate-700 hover:text-[#435DF9]"
            >
              {profile.photoUrl ? (
                <Avatar src={profile.photoUrl} name={profile.name} size="sm" />
              ) : (
                <UserIcon className="w-5 h-5" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 mb-5">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Schedule</h1>

            <CustomSelectDropdown
              ariaLabel="Select month"
              value={String(currentMonthIndex)}
              options={monthOptions}
              onChange={handleSelectMonthFromDropdown}
              align="right"
              triggerClassName="min-h-[38px] px-3 py-1.5 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-100"
              menuClassName="w-44"
            />
          </div>

          {/* Horizontally Swipeable & Scrollable Date Strip */}
          <div className="flex items-center gap-1 sm:gap-2 pb-1">
            <button
              type="button"
              aria-label="Previous days"
              onClick={() => handleShiftDay(-3)}
              className="min-h-[44px] w-8 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div
              ref={stripRef}
              onPointerDown={(e) => {
                if (!stripRef.current) return;
                dragStateRef.current = {
                  active: true,
                  startX: e.clientX,
                  scrollLeft: stripRef.current.scrollLeft,
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                if (!dragStateRef.current.active || !stripRef.current) return;
                const dx = e.clientX - dragStateRef.current.startX;
                if (Math.abs(dx) > 6) dragStateRef.current.moved = true;
                stripRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx;
              }}
              onPointerUp={() => {
                dragStateRef.current.active = false;
              }}
              onPointerCancel={() => {
                dragStateRef.current.active = false;
              }}
              onPointerLeave={() => {
                dragStateRef.current.active = false;
              }}
              className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory cursor-grab active:cursor-grabbing py-0.5"
              style={{ touchAction: 'pan-x' }}
            >
              {scrollableDays.map((day) => {
                const isSelected = day.iso === selectedDate;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => {
                      if (dragStateRef.current.moved) return;
                      onSelectDate(day.iso);
                    }}
                    aria-pressed={isSelected}
                    className={`snap-center shrink-0 w-[52px] sm:w-[60px] py-2.5 rounded-2xl flex flex-col items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-[#435DF9] text-white shadow-md shadow-[#435DF9]/30'
                        : 'bg-transparent text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-medium ${
                        isSelected ? 'text-indigo-100' : 'text-slate-400'
                      }`}
                    >
                      {day.dayShort}
                    </span>
                    <span className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                      {day.dayNum}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label="Next days"
              onClick={() => handleShiftDay(3)}
              className="min-h-[44px] w-8 flex items-center justify-center rounded-xl text-[#435DF9] hover:bg-[#EEF1FF] shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 animate-content-slide">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Daily Tasks Hourly Timeline */}
          <section className="lg:col-span-8 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-slate-900">Daily tasks</h2>
              <button
                type="button"
                onClick={openAddWizard}
                className="hidden sm:inline-flex min-h-[40px] px-4 py-2 rounded-xl bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs sm:text-sm font-semibold items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Add Schedule</span>
              </button>
            </div>

            <div className="space-y-4">
              {HOURS.map((hour) => {
                const slotTasks = dayTasks.filter((t) => t.startTime.startsWith(hour.slice(0, 2)));

                return (
                  <div
                    key={hour}
                    className="grid grid-cols-[44px_minmax(0,1fr)] sm:grid-cols-[54px_minmax(0,1fr)] gap-2.5 sm:gap-4 items-start"
                  >
                    <span className="text-xs font-medium text-slate-400 tabular-nums pt-3">
                      {hour}
                    </span>

                    <div className="min-w-0 min-h-[44px] border-t border-slate-100 pt-2.5">
                      {slotTasks.length > 0 && (
                        <div className="space-y-2.5">
                          {slotTasks.map((task) => {
                            const assignedMembers = task.memberIds
                              .map((uid) => memberMap.get(uid))
                              .filter((m): m is DirectoryMember => Boolean(m));
                            return (
                              <button
                                key={task.id}
                                type="button"
                                onMouseDown={() => startCardLongPress(task)}
                                onMouseUp={cancelCardLongPress}
                                onMouseLeave={cancelCardLongPress}
                                onTouchStart={() => startCardLongPress(task)}
                                onTouchEnd={cancelCardLongPress}
                                onTouchMove={cancelCardLongPress}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setCardActionTask(task);
                                }}
                                onClick={() => {
                                  if (cardDidLongPressRef.current) {
                                    cardDidLongPressRef.current = false;
                                    return;
                                  }
                                  onOpenTaskDetail(task);
                                }}
                                className={`w-full max-w-full overflow-hidden text-left rounded-2xl p-3.5 sm:p-4 transition-all border flex items-start justify-between gap-2.5 ${
                                  task.status === 'on_hold'
                                    ? 'bg-slate-100 border-slate-200 text-slate-500'
                                    : 'bg-[#F7F8FC] hover:bg-[#EEF1FF]/70 border-slate-200/70'
                                }`}
                              >
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1 min-w-0">
                                    <span className="truncate">{task.category}</span>
                                    <span aria-hidden="true" className="shrink-0">·</span>
                                    <span className="font-medium text-[#435DF9] truncate">{task.division}</span>
                                  </div>
                                  <p
                                    className={`text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2 break-words ${
                                      task.status === 'done' ? 'line-through text-slate-400' : ''
                                    }`}
                                  >
                                    {task.title}
                                  </p>
                                  <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
                                    <span className="text-xs text-slate-400 tabular-nums truncate min-w-0">
                                      {task.startTime} – {task.endTime}
                                    </span>
                                    {assignedMembers.length > 0 && (
                                      <div className="shrink-0">
                                        <AvatarStack members={assignedMembers} maxVisible={3} size="xs" />
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <MoreHorizontal className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {dayTasks.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
                  <p className="text-sm font-semibold text-slate-700 mb-1">
                    No schedules on {selectedDate}
                  </p>
                  <p className="text-xs text-slate-500 mb-4">
                    Tap the plus button to choose a date, add task details, and assign division members.
                  </p>
                  <button
                    type="button"
                    onClick={openAddWizard}
                    className="px-4 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold hover:bg-[#3249D6]"
                  >
                    Create First Schedule
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Right Context Panel on Desktop */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Today&apos;s Overview</h3>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl bg-[#F7F8FC] p-3">
                  <p className="text-xl font-bold text-slate-900 tabular-nums">
                    {tasks.filter((t) => t.status === 'open').length}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Open</p>
                </div>
                <div className="rounded-2xl bg-[#EEF1FF] p-3">
                  <p className="text-xl font-bold text-[#435DF9] tabular-nums">
                    {tasks.filter((t) => t.status === 'done').length}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">Done</p>
                </div>
                <div className="rounded-2xl bg-slate-100 p-3">
                  <p className="text-xl font-bold text-slate-600 tabular-nums">
                    {tasks.filter((t) => t.status === 'on_hold').length}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">On Hold</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Workspace Members</h3>
              <div className="space-y-3 max-h-[280px] overflow-y-auto pr-0.5">
                {connectedDirectory.map((member) => (
                  <div key={member.uid} className="flex items-center gap-3">
                    <Avatar src={member.photoUrl} name={member.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {member.name}
                        {member.uid === profile.uid ? ' (You)' : ''}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {member.division} · {member.jobTitle}
                      </p>
                    </div>
                  </div>
                ))}
                {connectedDirectory.length <= 1 && (
                  <p className="text-xs text-slate-400 pt-1">
                    Connect with teammates in Messages to see them here.
                  </p>
                )}
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Floating + Action Button — always pinned to viewport via portal */}
      {wizardStep === 'closed' && (
        <ModalPortal lockScroll={false}>
          <button
            type="button"
            aria-label="Add new schedule"
            onClick={openAddWizard}
            className="fixed bottom-6 right-6 z-30 w-14 h-14 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white shadow-lg shadow-[#435DF9]/35 flex items-center justify-center transition-transform active:scale-95"
          >
            <Plus className="w-6 h-6" />
          </button>
        </ModalPortal>
      )}

      {/* WIZARD MODALS: Step 1 Choose Date -> Step 2 Add Schedule -> Step 3 Planning */}
      {wizardStep !== 'closed' && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => {
              setDivisionDeleteMode(false);
              setWizardStep('closed');
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={
                wizardStep === 'calendar'
                  ? 'Choose Date'
                  : wizardStep === 'details'
                    ? 'Add Schedule'
                    : 'Task Planning'
              }
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[90dvh] overflow-y-auto no-scrollbar touch-auto overscroll-contain animate-sheet-up"
            >
            {/* STEP 1: Choose Date Calendar Sheet */}
            {wizardStep === 'calendar' && (
              <div className="p-6">
                <div className="flex items-center justify-between mb-5">
                  <div className="w-9" />
                  <h2 className="text-base font-bold text-slate-900">Choose Date</h2>
                  <button
                    type="button"
                    aria-label="Close calendar"
                    onClick={() => setWizardStep('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex items-center justify-between mb-4">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => {
                      if (calMonth === 0) {
                        setCalMonth(11);
                        setCalYear((y) => y - 1);
                      } else {
                        setCalMonth((m) => m - 1);
                      }
                    }}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    {MONTH_NAMES[calMonth]} {calYear}
                  </span>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => {
                      if (calMonth === 11) {
                        setCalMonth(0);
                        setCalYear((y) => y + 1);
                      } else {
                        setCalMonth((m) => m + 1);
                      }
                    }}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 mb-2">
                  {WEEKDAYS.map((d) => (
                    <span key={d} className="py-1">
                      {d}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1 mb-6">
                  {monthGrid.map((cell) => {
                    const isPicked = draft.date === cell.iso;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, date: cell.iso }))}
                        className={`h-10 rounded-xl text-sm font-semibold tabular-nums transition-colors ${
                          isPicked
                            ? 'bg-[#435DF9] text-white shadow-sm'
                            : cell.inCurrentMonth
                              ? 'text-slate-800 hover:bg-slate-100'
                              : 'text-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {cell.dayNum}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setWizardStep('details')}
                  className="w-full min-h-[48px] rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white font-semibold text-sm transition-colors"
                >
                  Apply date
                </button>
              </div>
            )}

            {/* STEP 2: Add Schedule Form */}
            {wizardStep === 'details' && (
              <form onSubmit={handleContinueToPlanning} className="p-6 space-y-4">
                <div className="flex items-center justify-between mb-1">
                  <button
                    type="button"
                    onClick={() => setWizardStep('calendar')}
                    className="min-h-[40px] px-2 -ml-2 rounded-xl hover:bg-slate-100 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 tabular-nums"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>{draft.date}</span>
                  </button>
                  <h2 className="text-base font-bold text-slate-900">Add Schedule</h2>
                  <button
                    type="button"
                    aria-label="Close schedule form"
                    onClick={() => setWizardStep('closed')}
                    className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div>
                  <label htmlFor="task-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Category <span className="text-[#435DF9]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="task-category"
                      type="text"
                      maxLength={60}
                      value={draft.category}
                      onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))}
                      placeholder="Type any category (e.g. Client Call, Sprint)..."
                      className="w-full h-12 pl-4 pr-10 rounded-2xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#435DF9]"
                    />
                    {draft.category.length > 0 && (
                      <button
                        type="button"
                        aria-label="Clear category"
                        onClick={() => setDraft((p) => ({ ...p, category: '' }))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-slate-200/70 flex items-center justify-center text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {categorySuggestions.map((cat) => {
                      const active = draft.category.trim().toLowerCase() === cat.toLowerCase();
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setDraft((p) => ({ ...p, category: cat }))}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                            active
                              ? 'bg-[#435DF9] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-[#EEF1FF] hover:text-[#435DF9]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                  {formErrors.category && (
                    <p className="text-xs text-slate-600 font-medium mt-1">{formErrors.category}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="task-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Task Title <span className="text-[#435DF9]">*</span>
                  </label>
                  <input
                    id="task-title"
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. UI Strategy"
                    className="w-full h-12 px-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#435DF9]"
                  />
                  {formErrors.title && (
                    <p className="text-xs text-slate-600 font-medium mt-1">{formErrors.title}</p>
                  )}
                </div>

                {/* Custom In-App Start / End Time Pickers */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-1.5">Start Time</p>
                    <CustomTimePicker
                      label="Start Time"
                      value={draft.startTime}
                      onChange={(t) => setDraft((p) => ({ ...p, startTime: t }))}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-1.5">End Time</p>
                    <CustomTimePicker
                      label="End Time"
                      value={draft.endTime}
                      onChange={(t) => setDraft((p) => ({ ...p, endTime: t }))}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="task-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Description
                  </label>
                  <textarea
                    id="task-desc"
                    rows={3}
                    value={draft.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Write agenda details, goals, or notes..."
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#435DF9] resize-none"
                  />
                </div>

                {/* Symmetrical Attachments: Upload | Use Link */}
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">Attachments</p>
                  <div className="grid grid-cols-2 gap-2.5 w-full">
                    <label className="h-11 px-3 rounded-2xl border border-slate-200 hover:border-[#435DF9] hover:bg-[#EEF1FF]/40 text-xs font-semibold text-slate-700 flex items-center justify-center gap-2 cursor-pointer transition-colors">
                      <Upload className="w-4 h-4 text-[#435DF9] shrink-0" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept=".pdf,.xls,.xlsx,.csv,image/jpeg,image/png,image/webp"
                        onChange={handleFileAttachment}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLinkAdder((v) => !v)}
                      className={`h-11 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                        showLinkAdder
                          ? 'border-[#435DF9] bg-[#EEF1FF]/60 text-[#435DF9]'
                          : 'border-slate-200 hover:border-[#435DF9] hover:bg-[#EEF1FF]/40 text-slate-700'
                      }`}
                    >
                      <Link2 className="w-4 h-4 text-[#435DF9] shrink-0" />
                      <span>Use Link</span>
                    </button>
                  </div>

                  {showLinkAdder && (
                    <div className="mt-2.5 flex items-center gap-2.5 w-full">
                      <input
                        type="url"
                        value={linkInput}
                        onChange={(e) => setLinkInput(e.target.value)}
                        placeholder="https://example.com"
                        className="flex-1 min-w-0 h-11 px-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#435DF9]"
                      />
                      <button
                        type="button"
                        onClick={handleAddLinkAttachment}
                        className="h-11 px-5 rounded-2xl bg-[#111827] hover:bg-slate-800 text-white text-xs font-semibold shrink-0 transition-colors"
                      >
                        Save
                      </button>
                    </div>
                  )}

                  {attachmentNotice && (
                    <p role="alert" className="mt-2 text-xs font-medium text-slate-700 bg-slate-100 px-3 py-2 rounded-xl">
                      {attachmentNotice}
                    </p>
                  )}

                  {draft.attachments.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {draft.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {att.type === 'excel' ? (
                              <FileSpreadsheet className="w-4 h-4 text-slate-600 shrink-0" />
                            ) : att.type === 'image' ? (
                              <ImageIcon className="w-4 h-4 text-[#435DF9] shrink-0" />
                            ) : att.type === 'link' ? (
                              <Link2 className="w-4 h-4 text-[#435DF9] shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 text-[#435DF9] shrink-0" />
                            )}
                            <span className="truncate font-medium text-slate-800">{att.name}</span>
                            <span className="text-slate-400 shrink-0 tabular-nums">{att.sizeLabel}</span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove attachment ${att.name}`}
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                attachments: p.attachments.filter((a) => a.id !== att.id),
                              }))
                            }
                            className="text-slate-400 hover:text-slate-800 p-1"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white font-semibold text-sm transition-colors"
                >
                  Continue to Planning
                </button>
              </form>
            )}

            {/* STEP 3: Planning Sheet matching Screen 3 mockup */}
            {wizardStep === 'planning' && (
              <div className="p-6 space-y-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      aria-label="Back to schedule details"
                      onClick={() => setWizardStep('details')}
                      className="w-8 h-8 -ml-1 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-400 font-medium">Task name</p>
                      <h2 className="text-xl font-bold text-slate-900 mt-0.5 truncate">{draft.title}</h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleFinishPlanning}
                    className="min-h-[42px] px-6 py-2 rounded-full bg-[#435DF9] hover:bg-[#3249D6] text-white text-sm font-semibold shadow-md shadow-[#435DF9]/30 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {saving ? 'Saving...' : 'Done'}
                  </button>
                </div>

                {/* Division Chips (Screen 3 Radio-Dot Style + Long-press to Delete with X) */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <p className="text-xs font-medium text-slate-400">Division</p>
                    {divisionDeleteMode && (
                      <button
                        type="button"
                        onClick={() => setDivisionDeleteMode(false)}
                        className="text-xs font-semibold text-[#435DF9] hover:underline"
                      >
                        Done editing
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {divisions.map((divName) => {
                      const active = selectedDivision === divName;
                      return (
                        <div key={divName} className="relative inline-flex">
                          <button
                            type="button"
                            onPointerDown={startDivisionLongPress}
                            onPointerUp={cancelDivisionLongPress}
                            onPointerLeave={cancelDivisionLongPress}
                            onPointerCancel={cancelDivisionLongPress}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              if (divisions.length > 1) setDivisionDeleteMode(true);
                            }}
                            onClick={() => {
                              if (divisionDidLongPressRef.current) {
                                divisionDidLongPressRef.current = false;
                                return;
                              }
                              setSelectedDivision(divName);
                            }}
                            className={`min-h-[38px] max-w-[200px] px-3.5 py-2 rounded-full text-xs font-semibold transition-all inline-flex items-center gap-2 ${
                              active
                                ? 'bg-[#435DF9] text-white shadow-sm shadow-[#435DF9]/25'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                            }`}
                          >
                            <span
                              className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                                active
                                  ? 'bg-white border-white'
                                  : 'border-slate-400 bg-transparent'
                              }`}
                            />
                            <span className="truncate">{divName}</span>
                          </button>

                          {divisionDeleteMode && divisions.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Delete division ${divName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteDivisionChip(divName);
                              }}
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 hover:bg-slate-700 text-white shadow-md flex items-center justify-center border-2 border-white transition-transform active:scale-90 animate-overlay-in"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      aria-label="Add new division"
                      onClick={() => {
                        setDivisionDeleteMode(false);
                        setCustomDivOpen((v) => !v);
                      }}
                      className="min-h-[38px] min-w-[38px] rounded-full bg-[#EEF1FF] text-[#435DF9] hover:bg-[#435DF9] hover:text-white flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {customDivOpen && (
                    <div className="mt-2.5 flex gap-2">
                      <input
                        type="text"
                        value={customDivName}
                        onChange={(e) => setCustomDivName(e.target.value)}
                        placeholder="New division name..."
                        className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleCreateCustomDivision}
                        className="px-4 h-10 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                {/* Add Members */}
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-2.5">Add members</p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {assignedMemberIds.map((uid) => {
                      const m = memberMap.get(uid);
                      if (!m) return null;
                      return (
                        <div key={uid} className="relative">
                          <Avatar src={m.photoUrl} name={m.name} size="md" />
                          {uid !== profile.uid && (
                            <button
                              type="button"
                              aria-label={`Remove ${m.name}`}
                              onClick={() => toggleMember(uid)}
                              className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      aria-label="Search and add members"
                      onClick={() => setMemberSearchOpen((v) => !v)}
                      className="w-10 h-10 rounded-full bg-[#EEF1FF] text-[#435DF9] hover:bg-[#435DF9] hover:text-white flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                  </div>

                  {memberSearchOpen && (
                    <div className="mt-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={memberQuery}
                          onChange={(e) => setMemberQuery(e.target.value)}
                          placeholder="Search registered members or divisions..."
                          className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
                        />
                      </div>
                      <div className="max-h-[276px] overflow-y-auto space-y-1 pr-0.5">
                        {filteredDirectory.map((member) => {
                          const picked = assignedMemberIds.includes(member.uid);
                          return (
                            <button
                              key={member.uid}
                              type="button"
                              onClick={() => toggleMember(member.uid)}
                              className="w-full h-[52px] px-2.5 rounded-xl hover:bg-white flex items-center justify-between gap-2 text-left shrink-0"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar src={member.photoUrl} name={member.name} size="sm" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-900 truncate">
                                    {member.name}
                                    {member.uid === profile.uid ? ' (You)' : ''}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate">{member.division}</p>
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold shrink-0 ${
                                  picked ? 'text-[#435DF9]' : 'text-slate-400'
                                }`}
                              >
                                {picked ? 'Added' : 'Add'}
                              </span>
                            </button>
                          );
                        })}
                        {connectedDirectory.length <= 1 && !memberQuery.trim() && (
                          <p className="text-[11px] text-slate-400 text-center py-2.5 px-2">
                            Connect with teammates in Messages first to assign them to tasks.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Deadline with Custom In-App Picker + No deadline toggle (Screen 3) */}
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-2.5">Deadline</p>
                  <div className="flex items-center gap-3">
                    <CustomDateTimePicker
                      value={deadline}
                      disabled={noDeadline}
                      onChange={(nextIso) => {
                        setNoDeadline(false);
                        setDeadline(nextIso);
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => setNoDeadline((v) => !v)}
                      className="min-h-[42px] px-2.5 rounded-xl inline-flex items-center gap-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-colors ${
                          noDeadline ? 'border-[#435DF9] bg-[#435DF9]' : 'border-slate-300 bg-white'
                        }`}
                      >
                        {noDeadline && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                      <span>No deadline</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>
        </ModalPortal>
      )}
      {/* Long-Press Action Sheet on Schedule Card */}
      {cardActionTask && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setCardActionTask(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Schedule options for ${cardActionTask.title}`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl shadow-2xl overflow-hidden touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-xs text-slate-400">Schedule Options</p>
                  <p className="text-sm font-bold text-slate-900 truncate">{cardActionTask.title}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close schedule options"
                  onClick={() => setCardActionTask(null)}
                  className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 space-y-1.5">
                {cardActionTask.creatorId === profile.uid && onShareTask && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = cardActionTask;
                      setCardActionTask(null);
                      setShareModalTask(target);
                    }}
                    className="w-full min-h-[48px] px-4 rounded-2xl hover:bg-[#EEF1FF] text-[#435DF9] text-sm font-semibold flex items-center gap-3"
                  >
                    <Share2 className="w-5 h-5" />
                    <span>Share</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = cardActionTask;
                    setCardActionTask(null);
                    onOpenTaskDetail(target);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-2xl hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-3"
                >
                  <MoreHorizontal className="w-5 h-5 text-slate-500" />
                  <span>Open Details</span>
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {shareModalTask && onShareTask && (
        <ShareTaskModal
          task={shareModalTask}
          currentUid={profile.uid}
          directory={directory}
          connectedUids={connectedUids}
          onClose={() => setShareModalTask(null)}
          onSaveMembers={onShareTask}
        />
      )}
    </div>
  );
};
