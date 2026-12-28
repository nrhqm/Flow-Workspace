import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Menu,
  MessageSquareText,
  MoreHorizontal,
  X,
} from 'lucide-react';
import type { AppView, DirectoryMember, TaskNote, WorkspaceTask } from '../types/workspace';
import { buildDateRangeStrip, buildMonthGrid, MONTH_NAMES, WEEKDAYS } from '../utils/workspaceLogic';
import { AvatarStack } from './Avatar';
import { ModalPortal } from './ModalPortal';

interface ActivityViewProps {
  selectedDate: string;
  onSelectDate: (isoDate: string) => void;
  tasks: WorkspaceTask[];
  notesByTask: Record<string, TaskNote[]>;
  directory: DirectoryMember[];
  onOpenTaskDetail: (task: WorkspaceTask) => void;
  onNavigateView: (view: AppView) => void;
  onOpenNav: () => void;
  registerOverlayBackHandler?: (handler: (() => boolean) | null) => void;
}

const ACTIVITY_HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00'];

export const ActivityView: React.FC<ActivityViewProps> = ({
  selectedDate,
  onSelectDate,
  tasks,
  notesByTask,
  directory,
  onOpenTaskDetail,
  onNavigateView,
  onOpenNav,
  registerOverlayBackHandler,
}) => {
  const touchStartX = useRef<number | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);

  const [yInit, mInit] = selectedDate.split('-').map(Number);
  const [calYear, setCalYear] = useState(yInit || 2026);
  const [calMonth, setCalMonth] = useState((mInit || 1) - 1);

  const scrollableDays = useMemo(() => buildDateRangeStrip(selectedDate, 10, 10), [selectedDate]);
  const monthGrid = useMemo(() => buildMonthGrid(calYear, calMonth), [calYear, calMonth]);
  const memberMap = useMemo(() => new Map(directory.map((m) => [m.uid, m])), [directory]);

  useEffect(() => {
    if (!registerOverlayBackHandler) return;
    if (!dateSheetOpen) {
      registerOverlayBackHandler(null);
      return;
    }
    registerOverlayBackHandler(() => {
      setDateSheetOpen(false);
      return true;
    });
    return () => registerOverlayBackHandler(null);
  }, [dateSheetOpen, registerOverlayBackHandler]);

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

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta > 95) {
      onNavigateView('schedule');
    } else if (delta < -95) {
      onNavigateView('today');
    }
  };

  return (
    <div
      className="flex-1 min-h-screen bg-[#F5F6FA] flex flex-col"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 lg:px-8 pt-4 pb-5 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto">
          {/* Header matching Screen 4 mockup: hamburger left, centered Activity, calendar icon right */}
          <div className="flex items-center justify-between mb-5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={onOpenNav}
              className="lg:hidden min-h-[42px] min-w-[42px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden lg:block w-10" />

            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Activity</h1>

            <button
              type="button"
              aria-label="Choose activity date"
              onClick={() => {
                const [y, m] = selectedDate.split('-').map(Number);
                setCalYear(y || 2026);
                setCalMonth((m || 1) - 1);
                setDateSheetOpen(true);
              }}
              className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-slate-100 text-slate-700 flex items-center justify-center"
            >
              <Calendar className="w-5 h-5" />
            </button>
          </div>

          {/* Swipeable Horizontal Day Selector matching Screen 4 */}
          <div
            ref={stripRef}
            className="flex items-center gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory py-0.5"
            style={{ touchAction: 'pan-x' }}
          >
            {scrollableDays.map((day) => {
              const isSelected = day.iso === selectedDate;
              return (
                <button
                  key={day.iso}
                  type="button"
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => onSelectDate(day.iso)}
                  aria-pressed={isSelected}
                  className={`snap-center shrink-0 w-[56px] sm:w-[68px] py-2.5 rounded-2xl flex flex-col items-center justify-center transition-colors ${
                    isSelected ? 'bg-[#F5F6FA]' : 'hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-base font-bold tabular-nums ${
                      isSelected ? 'text-[#435DF9]' : 'text-slate-700'
                    }`}
                  >
                    {day.dayNum}
                  </span>
                  <span
                    className={`text-[11px] font-medium mt-0.5 ${
                      isSelected ? 'text-[#435DF9]' : 'text-slate-400'
                    }`}
                  >
                    {day.dayShort}
                  </span>
                  <span
                    className={`mt-1.5 w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-[#435DF9]' : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-16 animate-content-slide">
        <div className="max-w-5xl mx-auto bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-7">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Activity Log</h2>
          </div>

          <div className="space-y-4">
            {ACTIVITY_HOURS.map((hour, hourIdx) => {
              const slotTasks = dayTasks.filter((t) => t.startTime.startsWith(hour.slice(0, 2)));

              return (
                <div
                  key={hour}
                  className="grid grid-cols-[44px_minmax(0,1fr)] sm:grid-cols-[54px_minmax(0,1fr)] gap-2.5 sm:gap-5 items-start"
                >
                  <span className="text-xs font-medium text-slate-400 tabular-nums pt-3">
                    {hour}
                  </span>

                  <div className="min-w-0 min-h-[48px] border-t border-slate-100 pt-2.5">
                    {slotTasks.length > 0 && (
                      <div className="space-y-3">
                        {slotTasks.map((task, idx) => {
                          const isPrimaryHighlight = hourIdx === 0 && idx === 0 && task.status !== 'on_hold';
                          const members = task.memberIds
                            .map((uid) => memberMap.get(uid))
                            .filter((m): m is DirectoryMember => Boolean(m));
                          const noteCount = (notesByTask[task.id] || []).length;

                          return (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => onOpenTaskDetail(task)}
                              className={`w-full max-w-full overflow-hidden text-left rounded-2xl p-4 sm:p-5 transition-all border ${
                                isPrimaryHighlight
                                  ? 'bg-[#435DF9] text-white border-[#435DF9] shadow-md shadow-[#435DF9]/20'
                                  : task.status === 'on_hold'
                                    ? 'bg-slate-100 text-slate-500 border-slate-200'
                                    : 'bg-[#F7F8FC] hover:bg-[#EEF1FF]/70 text-slate-900 border-slate-200/70'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2.5 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-[11px] tabular-nums truncate ${
                                      isPrimaryHighlight ? 'text-indigo-100' : 'text-slate-400'
                                    }`}
                                  >
                                    {task.startTime} – {task.endTime} · {task.division}
                                  </p>
                                  <p
                                    className={`text-sm sm:text-base font-bold mt-1 line-clamp-2 break-words ${
                                      task.status === 'done' ? 'line-through opacity-75' : ''
                                    }`}
                                  >
                                    {task.title}
                                  </p>
                                </div>
                                <MoreHorizontal
                                  className={`w-5 h-5 shrink-0 ${
                                    isPrimaryHighlight ? 'text-indigo-100' : 'text-slate-400'
                                  }`}
                                />
                              </div>

                              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-w-0">
                                <div className="flex items-center gap-2.5 min-w-0 flex-1 max-w-full">
                                  {members.length > 0 && (
                                    <div className="shrink-0">
                                      <AvatarStack members={members} maxVisible={3} size="xs" />
                                    </div>
                                  )}
                                  {task.location && (
                                    <span
                                      className={`text-xs inline-flex items-center gap-1 min-w-0 flex-1 overflow-hidden ${
                                        isPrimaryHighlight ? 'text-indigo-100' : 'text-slate-500'
                                      }`}
                                    >
                                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate block min-w-0">{task.location}</span>
                                    </span>
                                  )}
                                </div>

                                <span
                                  className={`text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                                    isPrimaryHighlight ? 'text-indigo-100' : 'text-slate-500'
                                  }`}
                                >
                                  <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                                  <span className="tabular-nums whitespace-nowrap">
                                    {noteCount} {noteCount === 1 ? 'note' : 'notes'}
                                  </span>
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* In-App Calendar Sheet from Top-Right Calendar Icon */}
      {dateSheetOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setDateSheetOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Choose Date"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-6 shadow-2xl touch-auto overscroll-contain animate-sheet-up"
            >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Choose Date</h2>
              <button
                type="button"
                aria-label="Close calendar"
                onClick={() => setDateSheetOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between mb-3">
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
                className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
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
                className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 mb-2">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthGrid.map((cell) => {
                const picked = cell.iso === selectedDate;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => {
                      onSelectDate(cell.iso);
                      setDateSheetOpen(false);
                    }}
                    className={`h-9 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                      picked
                        ? 'bg-[#435DF9] text-white'
                        : cell.inCurrentMonth
                          ? 'text-slate-800 hover:bg-slate-100'
                          : 'text-slate-300'
                    }`}
                  >
                    {cell.dayNum}
                  </button>
                );
              })}
            </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
