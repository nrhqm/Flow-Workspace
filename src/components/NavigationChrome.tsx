import React, { useState } from 'react';
import {
  Activity,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  MessageCircle,
  UserCircle2,
  X,
} from 'lucide-react';
import type { AppView } from '../types/workspace';
import { ModalPortal } from './ModalPortal';

interface NavigationChromeProps {
  activeView: AppView;
  unreadMessagesCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectView: (view: AppView) => void;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'schedule', label: 'Home', icon: CalendarDays },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'today', label: "Today's Task", icon: CheckSquare },
  { id: 'messages', label: 'Messages', icon: MessageCircle },
];

export const NavigationChrome: React.FC<NavigationChromeProps> = ({
  activeView,
  unreadMessagesCount,
  mobileOpen,
  onCloseMobile,
  onSelectView,
}) => {
  const [accountExpanded, setAccountExpanded] = useState(activeView === 'profile');

  const handleNavClick = (view: AppView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200/80">
      <div className="px-5 py-5 flex items-center justify-between border-b border-slate-100">
        <button
          type="button"
          onClick={() => handleNavClick('schedule')}
          className="flex items-center gap-2.5 text-left"
        >
          <img
            src="/icon.svg"
            alt="Flow Workspace"
            className="w-9 h-9 rounded-xl border border-slate-200/80 shadow-xs shrink-0 object-cover bg-white"
          />
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Flow Workspace
          </span>
        </button>

        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#EEF1FF] text-[#435DF9]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#435DF9]' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </span>
              {item.id === 'messages' && unreadMessagesCount > 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#435DF9] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {unreadMessagesCount}
                </span>
              )}
            </button>
          );
        })}

        {/* Account dropdown -> Profile */}
        <div className="pt-2 mt-2 border-t border-slate-100">
          <button
            type="button"
            aria-expanded={accountExpanded}
            onClick={() => setAccountExpanded((prev) => !prev)}
            className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap ${
              activeView === 'profile'
                ? 'bg-[#EEF1FF] text-[#435DF9]'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-3">
              <UserCircle2
                className={`w-5 h-5 shrink-0 ${
                  activeView === 'profile' ? 'text-[#435DF9]' : 'text-slate-400'
                }`}
              />
              <span>Account</span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                accountExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {accountExpanded && (
            <div className="mt-1 pl-9 pr-2 space-y-1 animate-slide-down">
              <button
                type="button"
                onClick={() => handleNavClick('profile')}
                aria-current={activeView === 'profile' ? 'page' : undefined}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-sm font-medium transition-colors ${
                  activeView === 'profile'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                Profile
              </button>
            </div>
          )}
        </div>
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop Permanent Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 h-screen sticky top-0">{navContent}</aside>

      {/* Mobile Top-Left Drawer Overlay */}
      {mobileOpen && (
        <ModalPortal>
          <div className="fixed inset-0 h-[100dvh] z-50 lg:hidden flex touch-none">
            <button
              type="button"
              aria-label="Close menu backdrop"
              onClick={onCloseMobile}
              className="fixed inset-0 h-[100dvh] bg-white/75 backdrop-blur-md animate-overlay-in"
            />
            <aside className="relative z-10 w-[280px] max-w-[82vw] h-full shadow-2xl touch-auto overscroll-contain animate-slide-right">
              {navContent}
            </aside>
          </div>
        </ModalPortal>
      )}
    </>
  );
};
