import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import { buildMonthGrid, MONTH_NAMES, WEEKDAYS } from '../utils/workspaceLogic';
import { ModalPortal } from './ModalPortal';

export interface CustomSelectDropdownProps {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (next: string) => void;
  placeholder?: string;
  triggerClassName?: string;
  menuClassName?: string;
  align?: 'left' | 'right';
  icon?: React.ReactNode;
  ariaLabel?: string;
}

export const CustomSelectDropdown: React.FC<CustomSelectDropdownProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select',
  triggerClassName = '',
  menuClassName = '',
  align = 'left',
  icon,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeOption = options.find((o) => o.value === value);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center justify-between gap-2 transition ${triggerClassName}`}
      >
        <span className="flex items-center gap-2 truncate">
          {icon}
          <span className="truncate">{activeOption ? activeOption.label : placeholder}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute top-full mt-1.5 z-50 bg-white rounded-2xl border border-slate-200/80 shadow-xl py-1.5 max-h-64 overflow-y-auto animate-slide-down ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${menuClassName || 'w-full min-w-[168px]'}`}
        >
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm text-left transition ${
                  selected
                    ? 'bg-[#EEF1FF] text-[#435DF9] font-semibold'
                    : 'text-slate-700 hover:bg-slate-50 font-medium'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {selected && <Check className="w-4 h-4 shrink-0 text-[#435DF9]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface CustomTimePickerProps {
  value: string; // HH:MM
  label?: string;
  onChange: (nextTime: string) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

export const CustomTimePicker: React.FC<CustomTimePickerProps> = ({
  value,
  label,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [hour, minute] = useMemo(() => {
    const parts = (value || '09:00').split(':');
    return [parts[0]?.padStart(2, '0') || '09', parts[1]?.padStart(2, '0') || '00'];
  }, [value]);

  const [draftHour, setDraftHour] = useState(hour);
  const [draftMinute, setDraftMinute] = useState(minute);

  const openPicker = () => {
    setDraftHour(hour);
    setDraftMinute(minute);
    setOpen(true);
  };

  const applyTime = () => {
    onChange(`${draftHour}:${draftMinute}`);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={openPicker}
        className="w-full h-12 px-3.5 rounded-2xl border border-slate-200 bg-white flex items-center justify-between text-sm font-medium text-slate-900 hover:border-[#435DF9] transition"
      >
        <span className="tabular-nums">{`${hour}:${minute}`}</span>
        <Clock className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-[70] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl touch-auto overscroll-contain animate-sheet-up"
            >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {label || 'Select Time'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {`${draftHour}:${draftMinute}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
                aria-label="Close time picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-5">
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2 text-center">Hour</p>
                <div className="h-48 overflow-y-auto no-scrollbar rounded-2xl bg-[#F5F6FA] p-1.5 space-y-1">
                  {HOURS.map((h) => {
                    const active = h === draftHour;
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setDraftHour(h)}
                        className={`w-full py-2 rounded-xl text-sm font-medium tabular-nums transition ${
                          active
                            ? 'bg-[#435DF9] text-white shadow-sm'
                            : 'text-slate-700 hover:bg-white'
                        }`}
                      >
                        {h}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-400 mb-2 text-center">Minute</p>
                <div className="h-48 overflow-y-auto no-scrollbar rounded-2xl bg-[#F5F6FA] p-1.5 space-y-1">
                  {MINUTES.map((m) => {
                    const active = m === draftMinute;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDraftMinute(m)}
                        className={`w-full py-2 rounded-xl text-sm font-medium tabular-nums transition ${
                          active
                            ? 'bg-[#435DF9] text-white shadow-sm'
                            : 'text-slate-700 hover:bg-white'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={applyTime}
              className="w-full h-11 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white font-semibold text-sm transition"
            >
              Apply time
            </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
};

interface CustomDateTimePickerProps {
  value: string; // YYYY-MM-DDTHH:MM
  disabled?: boolean;
  onChange: (nextIsoLocal: string) => void;
}

export function formatDeadlineDisplay(isoLocal: string): string {
  if (!isoLocal) return 'Set deadline';
  const [datePart, timePart] = isoLocal.split('T');
  if (!datePart) return isoLocal;
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return isoLocal;
  return `${d}-${m}-${y}, ${timePart || '17:00'}`;
}

export const CustomDateTimePicker: React.FC<CustomDateTimePickerProps> = ({
  value,
  disabled = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);

  const parsed = useMemo(() => {
    const [dPart, tPart] = (value || '').split('T');
    const now = new Date();
    const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const safeDate = dPart && /^\d{4}-\d{2}-\d{2}$/.test(dPart) ? dPart : fallbackDate;
    const [y, m] = safeDate.split('-').map(Number);
    const [hh, mm] = (tPart || '17:00').split(':');
    return {
      date: safeDate,
      year: y || now.getFullYear(),
      month: (m || 1) - 1,
      hour: (hh || '17').padStart(2, '0'),
      minute: (mm || '00').padStart(2, '0'),
    };
  }, [value]);

  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);
  const [draftDate, setDraftDate] = useState(parsed.date);
  const [draftHour, setDraftHour] = useState(parsed.hour);
  const [draftMinute, setDraftMinute] = useState(parsed.minute);

  const openPicker = () => {
    if (disabled) return;
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    setDraftDate(parsed.date);
    setDraftHour(parsed.hour);
    setDraftMinute(parsed.minute);
    setOpen(true);
  };

  const monthCells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const applyDeadline = () => {
    onChange(`${draftDate}T${draftHour}:${draftMinute}`);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={`flex-1 min-w-0 h-11 px-3 rounded-xl border flex items-center gap-2 text-xs font-medium transition ${
          disabled
            ? 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
            : 'border-slate-200 bg-white text-slate-800 hover:border-[#435DF9]'
        }`}
      >
        <Calendar className={`w-4 h-4 shrink-0 ${disabled ? 'text-slate-300' : 'text-[#435DF9]'}`} />
        <span className="truncate tabular-nums">{formatDeadlineDisplay(value)}</span>
      </button>

      {open && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-[70] bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl touch-auto overscroll-contain animate-sheet-up max-h-[90dvh] overflow-y-auto no-scrollbar"
            >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">Choose Deadline</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
                aria-label="Close deadline picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Month switcher */}
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-slate-900">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 mb-1.5">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 mb-4">
              {monthCells.map((cell) => {
                const selected = cell.iso === draftDate;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setDraftDate(cell.iso)}
                    className={`h-8 rounded-lg text-xs font-medium tabular-nums transition ${
                      selected
                        ? 'bg-[#435DF9] text-white font-semibold shadow-sm'
                        : cell.inCurrentMonth
                        ? 'text-slate-700 hover:bg-slate-100'
                        : 'text-slate-300'
                    }`}
                  >
                    {cell.dayNum}
                  </button>
                );
              })}
            </div>

            {/* Time Selector */}
            <div className="border-t border-slate-100 pt-3.5 mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-700">Time</span>
                <span className="text-xs font-semibold text-[#435DF9] tabular-nums">
                  {`${draftHour}:${draftMinute}`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="h-28 overflow-y-auto no-scrollbar rounded-xl bg-[#F5F6FA] p-1 space-y-1">
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setDraftHour(h)}
                      className={`w-full py-1.5 rounded-lg text-xs font-medium tabular-nums transition ${
                        h === draftHour ? 'bg-[#435DF9] text-white' : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      {h}:00
                    </button>
                  ))}
                </div>
                <div className="h-28 overflow-y-auto no-scrollbar rounded-xl bg-[#F5F6FA] p-1 space-y-1">
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDraftMinute(m)}
                      className={`w-full py-1.5 rounded-lg text-xs font-medium tabular-nums transition ${
                        m === draftMinute ? 'bg-[#435DF9] text-white' : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      :{m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={applyDeadline}
              className="w-full h-11 rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white font-semibold text-sm transition"
            >
              Apply deadline
            </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
};
