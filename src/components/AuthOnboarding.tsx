import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  ExternalLink,
  Phone,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { validateOnboardingForm } from '../utils/workspaceLogic';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ModalPortal } from './ModalPortal';

const GITHUB_APK_DOWNLOAD_URL =
  'https://github.com/nrhqm/Flow-Workspace/releases/latest/download/FlowWorkspace.apk';

let introOverlayShownOnce = false;

interface AuthOnboardingProps {
  mode: 'login' | 'verify_email' | 'onboarding';
  initialEmail?: string;
  initialName?: string;
  loading: boolean;
  authError: string | null;
  onGoogleLogin: () => Promise<void>;
  onEmailLogin: (email: string, password: string, botTrap?: string) => Promise<void>;
  onForgotPassword: (email: string) => Promise<string>;
  onResendVerification?: () => Promise<string>;
  onRefreshVerification?: () => Promise<void>;
  onSignOutToLogin?: () => Promise<void>;
  onCompleteOnboarding: (data: {
    name: string;
    division: string;
    company: string;
    phone: string;
  }) => Promise<void>;
}

export const AuthOnboarding: React.FC<AuthOnboardingProps> = ({
  mode,
  initialEmail = '',
  initialName = '',
  loading,
  authError,
  onGoogleLogin,
  onEmailLogin,
  onForgotPassword,
  onResendVerification,
  onRefreshVerification,
  onSignOutToLogin,
  onCompleteOnboarding,
}) => {
  // Login credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [botTrap, setBotTrap] = useState('');

  // Onboarding state
  const [name, setName] = useState(initialName);
  const [division, setDivision] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Modals & 2s Splash Intro Overlay (all using clean smooth animations)
  const { isInstallable, isInstalled, isNativeApp, isIOS, install } = usePWAInstall();
  const [introPhase, setIntroPhase] = useState<'visible' | 'exiting' | 'done'>(() =>
    mode === 'login' && !introOverlayShownOnce ? 'visible' : 'done'
  );
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [installGuideTitle, setInstallGuideTitle] = useState('Install Flow Workspace');
  const [termsOpen, setTermsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState('');

  useEffect(() => {
    if (mode !== 'login' || introOverlayShownOnce) return;
    introOverlayShownOnce = true;
    const exitTimer = window.setTimeout(() => {
      setIntroPhase('exiting');
    }, 2000);
    const doneTimer = window.setTimeout(() => {
      setIntroPhase('done');
    }, 2380);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [mode]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    setInstallGuideTitle('Install Flow Workspace (PWA)');
    setInstallGuideOpen(true);
  };

  const handleLoginFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (botTrap.trim()) {
      return;
    }
    await onEmailLogin(email.trim(), password, botTrap);
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = forgotEmail.trim() || email.trim();
    const msg = await onForgotPassword(target);
    setForgotMessage(msg);
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateOnboardingForm({ name, division, company, phone });
    if (!result.valid) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await onCompleteOnboarding({
        name: name.trim(),
        division: division.trim(),
        company: company.trim(),
        phone: phone.trim(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Email verification feedback
  const [verifyFeedback, setVerifyFeedback] = useState('');

  if (mode === 'verify_email') {
    return (
      <div className="min-h-screen bg-[#E5E7EB] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-[430px] bg-white rounded-[34px] shadow-[0_14px_40px_rgba(15,23,42,0.08)] p-7 sm:p-8 animate-sheet-up space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/icon.svg"
                alt=""
                className="w-7 h-7 rounded-lg border border-slate-200/80 object-cover bg-white shrink-0"
              />
              <span className="text-lg font-bold tracking-tight text-black truncate">
                Flow Workspace
              </span>
            </div>
            <span className="px-3 py-1.5 rounded-full bg-black text-white text-[9px] font-medium tracking-tight whitespace-nowrap shrink-0">
              copyright by eight studio
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#435DF9]">Email Verification Required</p>
            <h1 className="text-2xl font-bold text-black tracking-tight">Verify your email</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-semibold text-slate-900">{initialEmail}</span>. Open your inbox
              (and check Spam), tap the link, then click Continue below.
            </p>
          </div>

          {(verifyFeedback || authError) && (
            <div className="px-4 py-2.5 rounded-2xl bg-[#EEF1FF] text-[#435DF9] text-xs font-medium leading-relaxed">
              {verifyFeedback || authError}
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefreshVerification?.()}
              className="w-full h-12 rounded-full bg-[#435DF9] hover:bg-[#3249D6] text-white font-semibold text-sm transition-colors disabled:opacity-60"
            >
              I&apos;ve Verified, Continue
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                const msg = (await onResendVerification?.()) || '';
                if (msg) setVerifyFeedback(msg);
              }}
              className="w-full h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors"
            >
              Resend Verification Link
            </button>
            <button
              type="button"
              onClick={() => void onSignOutToLogin?.()}
              className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Back to Log in
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'onboarding') {
    return (
      <div className="min-h-screen bg-[#E5E7EB] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-[430px] bg-white rounded-[34px] shadow-[0_14px_40px_rgba(15,23,42,0.08)] p-7 sm:p-8 animate-sheet-up">
          <div className="flex items-center justify-between gap-3 mb-7">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/icon.svg"
                alt=""
                className="w-7 h-7 rounded-lg border border-slate-200/80 object-cover bg-white shrink-0"
              />
              <span className="text-lg font-bold tracking-tight text-black truncate">
                Flow Workspace
              </span>
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-black text-white text-[9px] font-medium tracking-tight whitespace-nowrap shrink-0">
              copyright by eight studio
            </span>
          </div>

          <form onSubmit={handleOnboardingSubmit} noValidate>
            <p className="text-xs font-semibold text-[#435DF9] mb-1.5">Complete Profile</p>
            <h1 className="text-2xl font-bold text-black tracking-tight mb-1.5">
              Your Workspace Identity
            </h1>
            <p className="text-xs text-slate-500 mb-6 leading-relaxed">
              {initialEmail ? `Signed in as ${initialEmail}. ` : ''}
              Fill in your details so teammates can find you across schedules and messages.
            </p>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="onboard-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name <span className="text-[#435DF9]">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    id="onboard-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Your full name"
                    className="w-full h-12 pl-10 pr-4 rounded-full bg-white border border-slate-300 text-sm text-slate-900 focus:border-[#435DF9]"
                  />
                </div>
                {errors.name && <p className="text-xs text-slate-600 font-medium mt-1">{errors.name}</p>}
              </div>

              <div>
                <label htmlFor="onboard-division" className="block text-xs font-semibold text-slate-700 mb-1">
                  Division <span className="text-[#435DF9]">*</span>
                </label>
                <input
                  id="onboard-division"
                  type="text"
                  value={division}
                  onChange={(e) => setDivision(e.target.value)}
                  placeholder="e.g. Operations, Product, Engineering"
                  className="w-full h-12 px-4 rounded-full bg-white border border-slate-300 text-sm text-slate-900 focus:border-[#435DF9]"
                />
                {errors.division && <p className="text-xs text-slate-600 font-medium mt-1">{errors.division}</p>}
              </div>

              <div>
                <label htmlFor="onboard-company" className="block text-xs font-semibold text-slate-700 mb-1">
                  Company <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    id="onboard-company"
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="e.g. Your company or studio"
                    className="w-full h-12 pl-10 pr-4 rounded-full bg-white border border-slate-300 text-sm text-slate-900 focus:border-[#435DF9]"
                  />
                </div>
                {errors.company && <p className="text-xs text-slate-600 font-medium mt-1">{errors.company}</p>}
              </div>

              <div>
                <label htmlFor="onboard-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone Number <span className="text-[#435DF9]">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    id="onboard-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+62 812-3456-7890"
                    className="w-full h-12 pl-10 pr-4 rounded-full bg-white border border-slate-300 text-sm text-slate-900 tabular-nums focus:border-[#435DF9]"
                  />
                </div>
                {errors.phone && <p className="text-xs text-slate-600 font-medium mt-1">{errors.phone}</p>}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-6 h-12 rounded-full bg-black hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <span>{submitting ? 'Saving...' : 'Continue to Schedule'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {onSignOutToLogin && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onSignOutToLogin()}
                className="w-full mt-2.5 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors disabled:opacity-60"
              >
                Back to Log in
              </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#E2E4E9] flex items-center justify-center px-4 py-6 sm:py-8">
      {introPhase !== 'done' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="What's New intro overlay"
          className={`fixed inset-0 z-[80] bg-[#4D6BFF] text-white overflow-hidden flex flex-col justify-between select-none transition-all duration-350 ease-out ${
            introPhase === 'exiting'
              ? 'opacity-0 scale-[1.02] pointer-events-none'
              : 'opacity-100 scale-100 animate-splash-backdrop'
          }`}
        >
          {/* Top-right white metaball pill + edge circle */}
          <svg
            viewBox="0 0 360 130"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-[14%] sm:top-[6%] w-[215px] sm:w-[400px] lg:w-[500px] h-auto animate-splash-shape-right"
          >
            <path
              d="M65 130A65 65 0 0 1 65 0H200C232 0 246 22 265 22C284 22 298 0 330 0H370V130H330C298 130 284 108 265 108C246 108 232 130 200 130H65Z"
              fill="#FFFFFF"
            />
          </svg>

          {/* Bottom-left white semicircle */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 bottom-[14%] sm:bottom-[10%] w-12 h-24 sm:w-20 sm:h-40 rounded-r-full bg-white animate-splash-shape-left"
          />

          {/* Top row (Mobile Google wordmark matching Mobile Overlay mockup) */}
          <div className="relative z-10 px-6 pt-5 sm:pt-8">
            <span className="sm:hidden text-sm font-medium tracking-tight text-white/95">
              Google
            </span>
          </div>

          {/* Center Hero Content */}
          <div className="relative z-10 px-7 sm:px-14 lg:px-24 my-auto w-full animate-splash-hero">
            <div className="max-w-[330px] sm:max-w-[780px] mx-auto">
              <h2 className="text-[36px] sm:text-[56px] lg:text-[64px] font-bold tracking-tight leading-[1.06] text-white">
                What&apos;s New?
              </h2>
              <p className="mt-2.5 text-[15px] sm:text-[21px] lg:text-[24px] font-medium text-white/95 leading-snug">
                Since you left, a lot has changed around here. Come and visit our new place!
              </p>
              <p className="mt-5 text-right text-xs sm:text-[15px] font-medium text-white/95">
                Koperasi PPA Sejahtera
              </p>
            </div>
          </div>

          {/* Bottom Bar */}
          <div className="relative z-10 px-6 sm:px-12 pb-6 sm:pb-8 flex items-center justify-between text-xs sm:text-sm font-medium text-white/95">
            <span>flow by eight studio</span>
            <span className="tabular-nums">2026</span>
            <span className="hidden sm:inline">Google</span>
          </div>
        </div>
      )}

      <div className="w-full max-w-[420px] space-y-5 animate-page-enter">
        {/* TOP WHITE LOGIN CARD (Matches login_page_82fdec97.png) */}
        <section className="bg-white rounded-[34px] shadow-[0_14px_38px_rgba(15,23,42,0.08)] px-6 sm:px-8 pt-7 pb-8">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/icon.svg"
                alt=""
                className="w-7 h-7 rounded-lg border border-slate-200/80 object-cover bg-white shrink-0"
              />
              <span className="text-[15.5px] sm:text-[18px] font-bold tracking-tight text-black whitespace-nowrap">
                Flow Workspace
              </span>
            </div>
            <span className="px-2.5 sm:px-3.5 py-1.5 rounded-full bg-black text-white text-[8px] sm:text-[9px] font-medium tracking-tight whitespace-nowrap shrink-0">
              copyright by eight studio
            </span>
          </div>

          <h1 className="text-[31px] font-bold text-black tracking-tight mt-8 mb-6 leading-none">
            Log in
          </h1>

          {authError && (
            <div
              role="alert"
              className="mb-4 px-4 py-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs leading-relaxed animate-slide-down"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleLoginFormSubmit} className="space-y-4">
            <div className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden" aria-hidden="true">
              <label htmlFor="workspace-website">Website</label>
              <input
                id="workspace-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={botTrap}
                onChange={(e) => setBotTrap(e.target.value)}
              />
            </div>

            <div>
              <input
                type="email"
                aria-label="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e-mail address"
                className="w-full h-[54px] px-6 rounded-full bg-white border border-slate-400/80 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#435DF9] transition-colors"
              />
            </div>

            <div className="w-full h-[54px] pl-6 pr-2 rounded-full bg-white border border-slate-400/80 focus-within:border-[#435DF9] flex items-center gap-2 transition-colors">
              <input
                type="password"
                aria-label="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="password"
                className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(email);
                  setForgotMessage('');
                  setForgotOpen(true);
                }}
                className="h-9 px-5 rounded-full bg-[#8A8A8A] hover:bg-slate-600 text-white text-xs font-medium shrink-0 transition-colors"
              >
                i forgot
              </button>
            </div>

            {/* Legal micro-text + Merged Black Metaball [Login + Google G] Button */}
            <div className="pt-2 flex items-center justify-between gap-2.5">
              <p className="text-[7.5px] sm:text-[8px] leading-[1.32] text-slate-600 text-justify max-w-[144px]">
                By logging in with your Google account, you acknowledge and agree to the
                application&apos;s Terms and Conditions of Use.
              </p>

              {/* Merged Black Metaball Shape matching mockup */}
              <div className="relative w-[178px] h-[50px] shrink-0 select-none">
                <svg
                  viewBox="0 0 178 50"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  <path
                    d="M25 0H104C112.5 0 118 4.2 122.5 7.4C125.5 9.5 128.5 9.5 131.5 7.4C136 4.2 141.5 0 153 0C166.8 0 178 11.2 178 25C178 38.8 166.8 50 153 50C141.5 50 136 45.8 131.5 42.6C128.5 40.5 125.5 40.5 122.5 42.6C118 45.8 112.5 50 104 50H25C11.2 50 0 38.8 0 25C0 11.2 11.2 0 25 0Z"
                    fill="#000000"
                  />
                </svg>

                <div className="relative z-10 w-full h-full flex items-center">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-[126px] h-full rounded-l-full text-white font-semibold text-base tracking-tight flex items-center justify-center hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    {loading ? '...' : 'Login'}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onGoogleLogin}
                    aria-label="Continue with Google"
                    className="w-[52px] h-full rounded-r-full flex items-center justify-center hover:scale-105 transition-transform disabled:opacity-60"
                  >
                    <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.86-3c-.98.66-2.23 1.06-3.42 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </form>

          <div className="mt-9 text-center">
            <button
              type="button"
              onClick={() => setTermsOpen(true)}
              className="text-xs font-semibold text-[#4D6BFF] hover:underline"
            >
              Terms and Condition
            </button>
          </div>
        </section>

        {/* BOTTOM ROYAL BLUE "WHAT'S NEW?" CARD (Matches login_page_82fdec97.png) */}
        <section className="bg-[#4D6BFF] rounded-[34px] shadow-[0_14px_38px_rgba(77,107,255,0.28)] px-5 sm:px-8 py-7 text-white">
          <h2 className="text-[28px] sm:text-[30px] font-bold tracking-tight leading-tight mb-3">
            What&apos;s New?
          </h2>
          <p className="text-xs sm:text-[13px] text-white/95 leading-[1.6] mb-7">
            We realize that a simple workflow is not enough to achieve a greater purpose. We
            continuously strive to improve and develop our platform so that its benefits can be
            experienced by everyone.
          </p>

          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10.5px] font-medium text-white hover:opacity-85 transition-opacity shrink-0"
            >
              <span>Support &amp; Development</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </button>

            {!isNativeApp && !isInstalled && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="px-2.5 sm:px-3 py-1.5 rounded-full border border-white/90 hover:bg-white/15 text-[9.5px] sm:text-[10.5px] font-medium text-white transition-colors whitespace-nowrap"
                >
                  Install from Web
                </button>
                <a
                  href={GITHUB_APK_DOWNLOAD_URL}
                  download="FlowWorkspace.apk"
                  rel="noopener noreferrer"
                  className="px-2.5 sm:px-3.5 py-1.5 rounded-full border border-white/90 hover:bg-white/15 text-[9.5px] sm:text-[10.5px] font-medium text-white transition-colors whitespace-nowrap inline-flex items-center justify-center"
                >
                  Download
                </a>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* White Overlay: Forgot Password Sheet */}
      {forgotOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setForgotOpen(false)}
          >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Reset password"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleForgotSubmit}
            className="w-full sm:max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-6 shadow-2xl space-y-4 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Reset Password</h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setForgotOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Enter your registered email address and we will send password recovery instructions.
            </p>
            <input
              type="email"
              required
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="e-mail address"
              className="w-full h-11 px-4 rounded-full bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#435DF9]"
            />
            {forgotMessage && (
              <p className="text-xs font-medium text-[#435DF9] bg-[#EEF1FF] px-3.5 py-2.5 rounded-2xl">
                {forgotMessage}
              </p>
            )}
            <button
              type="submit"
              className="w-full h-11 rounded-full bg-black hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
            >
              Send Recovery Link
            </button>
          </form>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Terms & Conditions Sheet */}
      {termsOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setTermsOpen(false)}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Terms and Conditions"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-6 shadow-2xl space-y-4 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Terms and Condition</h3>
              <button
                type="button"
                aria-label="Close terms"
                onClick={() => setTermsOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 leading-relaxed space-y-2.5 max-h-64 overflow-y-auto">
              <p>
                Flow Workspace provides daily schedule management, division task tracking,
                activity proof logs, and team messaging for internal workspace collaboration.
              </p>
              <p>
                To keep workspace storage fast and secure, shared task logs and message histories
                follow an automatic 60-day retention cycle.
              </p>
              <p>
                By signing in, you agree to keep your account credentials confidential and respect
                team community guidelines.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTermsOpen(false)}
              className="w-full h-11 rounded-full bg-[#4D6BFF] hover:bg-[#3249D6] text-white text-sm font-semibold transition-colors"
            >
              Close
            </button>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Support & Development Sheet */}
      {supportOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setSupportOpen(false)}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Support and Development"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-6 shadow-2xl space-y-4 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Support &amp; Development</h3>
              <button
                type="button"
                aria-label="Close support"
                onClick={() => setSupportOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Flow Workspace is crafted by Eight Studio for fast mobile-first collaboration across
              schedules, division tasks, and team communities.
            </p>
            <button
              type="button"
              onClick={() => {
                setSupportOpen(false);
                void onGoogleLogin();
              }}
              className="w-full h-11 rounded-full bg-[#4D6BFF] hover:bg-[#3249D6] text-white text-sm font-semibold transition-colors"
            >
              Sign in with Google
            </button>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* White Overlay: Android / Web App Install Guide Modal */}
      {installGuideOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 touch-none animate-overlay-in"
            onClick={() => setInstallGuideOpen(false)}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={installGuideTitle}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white border border-slate-200/80 rounded-t-[28px] sm:rounded-[28px] p-6 shadow-2xl animate-sheet-up"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EEF1FF] text-[#435DF9] flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">{installGuideTitle}</h3>
                  <p className="text-xs text-slate-400">Android &amp; Mobile Web App</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setInstallGuideOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-600 leading-relaxed mb-5">
                <li className="p-3 rounded-2xl bg-[#F5F6FA]">
                  <span className="font-semibold text-slate-900">1.</span> Tap the{' '}
                  <span className="font-semibold text-slate-900">Share</span> button in Safari.
                </li>
                <li className="p-3 rounded-2xl bg-[#F5F6FA]">
                  <span className="font-semibold text-slate-900">2.</span> Choose{' '}
                  <span className="font-semibold text-slate-900">Add to Home Screen</span> and tap Add.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-600 leading-relaxed mb-5">
                <li className="p-3 rounded-2xl bg-[#F5F6FA]">
                  <span className="font-semibold text-slate-900">1.</span> Tap your browser menu (
                  <span className="font-semibold text-slate-900">⋮</span> in Chrome/Edge) or the
                  install icon in the address bar.
                </li>
                <li className="p-3 rounded-2xl bg-[#F5F6FA]">
                  <span className="font-semibold text-slate-900">2.</span> Select{' '}
                  <span className="font-semibold text-slate-900">Install app</span> /{' '}
                  <span className="font-semibold text-slate-900">Add to Home screen</span> to launch
                  Flow Workspace as a standalone PWA.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setInstallGuideOpen(false)}
              className="w-full h-11 rounded-full bg-[#4D6BFF] hover:bg-[#3249D6] text-white text-sm font-semibold transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
};
