import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  LayoutGrid,
  Menu,
  PauseCircle,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { AppView, DirectoryMember, TaskStatus, WorkspaceTask } from '../types/workspace';
import {
  canPinAndroidHomeWidget,
  requestPinAndroidHomeWidget,
} from '../services/notifications';
import {
  canDeleteTask,
  countTasksByTab,
  filterTasksByTab,
  formatTimeDisplay,
} from '../utils/workspaceLogic';
import { AvatarStack } from './Avatar';
import { ModalPortal } from './ModalPortal';
import { ShareTaskModal } from './ShareTaskModal';

interface TodaysTaskViewProps {
  currentUid: string;
  tasks: WorkspaceTask[];
  directory: DirectoryMember[];
  connectedUids?: string[];
  onNavigateView: (view: AppView) => void;
  onOpenNav: () => void;
  onOpenNewTask: () => void;
  onOpenTaskDetail: (task: WorkspaceTask) => void;
  onUpdateStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onShareTask?: (taskId: string, nextMemberIds: string[]) => Promise<void>;
  registerOverlayBackHandler?: (handler: (() => boolean) | null) => void;
}

export const TodaysTaskView: React.FC<TodaysTaskViewProps> = ({
  currentUid,
  tasks,
  directory,
  connectedUids = [],
  onNavigateView,
  onOpenNav,
  onOpenNewTask,
  onOpenTaskDetail,
  onUpdateStatus,
  onDeleteTask,
  onShareTask,
  registerOverlayBackHandler,
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'closed' | 'archived'>('all');
  const [actionTask, setActionTask] = useState<WorkspaceTask | null>(null);
  const [shareModalTask, setShareModalTask] = useState<WorkspaceTask | null>(null);
  const [canPinWidget, setCanPinWidget] = useState(false);
  const [widgetNotice, setWidgetNotice] = useState('');
  const longPressTimer = useRef<number | null>(null);

  useEffect(() => {
    setCanPinWidget(canPinAndroidHomeWidget());
  }, []);

  const handlePinHomeWidget = () => {
    const ok = requestPinAndroidHomeWidget();
    setWidgetNotice(
      ok
        ? 'Confirm on the Android prompt to place Daily Tasks on your Home Screen.'
        : 'Long-press your Android Home Screen → Widgets → Flow Workspace to add Daily Tasks.'
    );
    window.setTimeout(() => setWidgetNotice(''), 4500);
  };
  const didLongPressRef = useRef(false);
  const touchStartX = useRef<number | null>(null);

  const memberMap = useMemo(() => new Map(directory.map((m) => [m.uid, m])), [directory]);
  const counts = useMemo(() => countTasksByTab(tasks), [tasks]);
  const filteredTasks = useMemo(() => filterTasksByTab(tasks, filter), [tasks, filter]);

  useEffect(() => {
    if (!registerOverlayBackHandler) return;
    if (!actionTask && !shareModalTask) {
      registerOverlayBackHandler(null);
      return;
    }
    registerOverlayBackHandler(() => {
      if (shareModalTask) {
        setShareModalTask(null);
        return true;
      }
      setActionTask(null);
      return true;
    });
    return () => registerOverlayBackHandler(null);
  }, [actionTask, shareModalTask, registerOverlayBackHandler]);

  const todayFormatted = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date()),
    []
  );

  const startLongPress = (task: WorkspaceTask) => {
    didLongPressRef.current = false;
    longPressTimer.current = window.setTimeout(() => {
      didLongPressRef.current = true;
      setActionTask(task);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta < -90) {
      onNavigateView('messages');
    } else if (delta > 90) {
      onNavigateView('activity');
    }
  };

  return (
    <div
      className="flex-1 min-h-screen bg-[#F5F6FA] flex flex-col"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top Bar matching Screen 5 mockup */}
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 lg:px-8 pt-3 pb-3.5 sm:pt-4 sm:pb-5 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between gap-2 mb-3.5 sm:mb-5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={onOpenNav}
              className="lg:hidden min-h-[42px] min-w-[42px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center justify-center gap-6 sm:gap-10 flex-1 border-b border-slate-100 pb-2">
              <button
                type="button"
                onClick={() => onNavigateView('messages')}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 transition-colors whitespace-nowrap"
              >
                Messages
              </button>
              <button
                type="button"
                aria-current="page"
                className="text-sm font-bold text-slate-900 relative whitespace-nowrap after:content-[''] after:absolute after:-bottom-2 after:left-0 after:right-0 after:h-0.5 after:bg-slate-900 after:rounded-full"
              >
                Today&apos;s Task
              </button>
              <button
                type="button"
                onClick={() => onNavigateView('activity')}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 transition-colors whitespace-nowrap"
              >
                Last Activity
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Today&apos;s Task</h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">{todayFormatted}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canPinWidget && (
                <button
                  type="button"
                  onClick={handlePinHomeWidget}
                  aria-label="Add Daily Tasks widget to Android Home Screen"
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#435DF9]" />
                  <span>Home Widget</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenNewTask}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#EEF1FF] hover:bg-[#435DF9] text-[#435DF9] hover:text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>New Task</span>
              </button>
            </div>
          </div>

          {widgetNotice && (
            <div className="mb-3 px-3.5 py-2 rounded-2xl bg-[#EEF1FF] text-[#435DF9] text-xs font-medium animate-slide-down">
              {widgetNotice}
            </div>
          )}

          {/* Segmented Filter Tabs */}
          <div className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'open', label: 'Open', count: counts.open },
                { id: 'closed', label: 'Closed', count: counts.closed },
                { id: 'archived', label: 'Archived', count: counts.archived },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[#435DF9]' : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center tabular-nums ${
                      active ? 'bg-[#435DF9] text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-16 animate-content-slide">
        <div className="max-w-5xl mx-auto">
          {filteredTasks.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200/80 p-10 text-center">
              <p className="text-sm font-semibold text-slate-700">No tasks in this category</p>
              <p className="text-xs text-slate-500 mt-1">
                Add a new task or switch tabs to view other tasks.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredTasks.map((task) => {
                const members = task.memberIds
                  .map((uid) => memberMap.get(uid))
                  .filter((m): m is DirectoryMember => Boolean(m));
                const isDone = task.status === 'done';
                const isHold = task.status === 'on_hold';

                return (
                  <article
                    key={task.id}
                    onMouseDown={() => startLongPress(task)}
                    onMouseUp={cancelLongPress}
                    onMouseLeave={cancelLongPress}
                    onTouchStart={() => startLongPress(task)}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setActionTask(task);
                    }}
                    className={`rounded-3xl p-5 border transition-all overflow-hidden ${
                      isHold
                        ? 'bg-slate-200/85 border-slate-300 text-slate-500'
                        : 'bg-white border-slate-200/80 hover:border-[#435DF9]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (didLongPressRef.current) {
                            didLongPressRef.current = false;
                            return;
                          }
                          onOpenTaskDetail(task);
                        }}
                        className="text-left min-w-0 flex-1 overflow-hidden"
                      >
                        <h2
                          className={`text-base font-bold leading-snug line-clamp-2 break-words ${
                            isDone
                              ? 'line-through text-slate-400'
                              : isHold
                                ? 'text-slate-600'
                                : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </h2>
                        <p className="text-xs text-slate-500 mt-1 truncate">
                          {task.category} · {task.division}
                          {isHold ? ' · On Hold' : ''}
                        </p>
                      </button>

                      {/* Strictly only the circular completion check button — no "..." button */}
                      <button
                        type="button"
                        aria-label={isDone ? `Reopen ${task.title}` : `Complete ${task.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void onUpdateStatus(task.id, isDone ? 'open' : 'done');
                        }}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                          isDone
                            ? 'bg-[#435DF9] text-white'
                            : 'border-2 border-slate-300 text-transparent hover:border-[#435DF9]'
                        }`}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3 min-w-0">
                      <span className="text-xs text-slate-400 tabular-nums truncate min-w-0">
                        Today {formatTimeDisplay(task.startTime)} – {formatTimeDisplay(task.endTime)}
                      </span>
                      {members.length > 0 && (
                        <div className="shrink-0">
                          <AvatarStack members={members} maxVisible={3} size="xs" />
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Long-Press Action Sheet: On Hold, Done, Delete (Creator Only) */}
      {actionTask && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => setActionTask(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Task options for ${actionTask.title}`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl shadow-2xl overflow-hidden touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-xs text-slate-400">Task Options</p>
                  <p className="text-sm font-bold text-slate-900 truncate">{actionTask.title}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close task options"
                  onClick={() => setActionTask(null)}
                  className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 space-y-1.5">
                {actionTask.creatorId === currentUid && onShareTask && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionTask;
                      setActionTask(null);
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
                  onClick={async () => {
                    await onUpdateStatus(actionTask.id, actionTask.status === 'on_hold' ? 'open' : 'on_hold');
                    setActionTask(null);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-2xl hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-3"
                >
                  <PauseCircle className="w-5 h-5 text-slate-500" />
                  <span>{actionTask.status === 'on_hold' ? 'Resume Task' : 'On Hold'}</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateStatus(actionTask.id, actionTask.status === 'done' ? 'open' : 'done');
                    setActionTask(null);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-2xl hover:bg-[#EEF1FF] text-[#435DF9] text-sm font-semibold flex items-center gap-3"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>{actionTask.status === 'done' ? 'Mark as Open' : 'Done'}</span>
                </button>

                {canDeleteTask(actionTask, currentUid) ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteTask(actionTask.id);
                      setActionTask(null);
                    }}
                    className="w-full min-h-[48px] px-4 rounded-2xl hover:bg-slate-100 text-slate-700 text-sm font-semibold flex items-center gap-3"
                  >
                    <Trash2 className="w-5 h-5 text-slate-500" />
                    <span>Delete</span>
                  </button>
                ) : (
                  <div className="px-4 py-3 rounded-2xl bg-slate-50 text-xs text-slate-500">
                    Only the task creator can delete this task.
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
      {shareModalTask && onShareTask && (
        <ShareTaskModal
          task={shareModalTask}
          currentUid={currentUid}
          directory={directory}
          connectedUids={connectedUids}
          onClose={() => setShareModalTask(null)}
          onSaveMembers={onShareTask}
        />
      )}
    </div>
  );
};
