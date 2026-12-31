import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Menu,
  Pencil,
  Search,
  X,
} from 'lucide-react';
import type { AccountVisibility, DirectoryMember, UserProfile } from '../types/workspace';
import { convertImageFileToWebp } from '../utils/mediaUtils';
import { validateAndSanitizeUpload } from '../utils/security';
import {
  generateOtpCode,
  PATTERNS,
  validateOnboardingForm,
  verifyOtpCode,
} from '../utils/workspaceLogic';
import { Avatar } from './Avatar';
import { ModalPortal } from './ModalPortal';

interface ProfileViewProps {
  profile: UserProfile;
  directory: DirectoryMember[];
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onUpdateCredentials: (payload: {
    newEmail?: string;
    newPassword?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onSendResetEmail: () => Promise<{ ok: boolean; message: string }>;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<{ ok: boolean; error?: string }>;
  onOpenNav: () => void;
  registerOverlayBackHandler?: (handler: (() => boolean) | null) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  directory,
  onUpdateProfile,
  onUpdateCredentials,
  onSendResetEmail,
  onLogout,
  onDeleteAccount,
  onOpenNav,
  registerOverlayBackHandler,
}) => {
  // Photo long-press / click action buttons
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const longPressTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Basic info card editing
  const [editingBio, setEditingBio] = useState(false);
  const [name, setName] = useState(profile.name);
  const [division, setDivision] = useState(profile.division);
  const [company, setCompany] = useState(profile.company);
  const [phone, setPhone] = useState(profile.phone);
  const [bioErrors, setBioErrors] = useState<Record<string, string>>({});
  const [bioSavedNotice, setBioSavedNotice] = useState('');

  // Real Firebase Email & Password management
  const [credStep, setCredStep] = useState<'idle' | 'edit'>('idle');
  const [newEmail, setNewEmail] = useState(profile.email);
  const [newPassword, setNewPassword] = useState('');
  const [credSaving, setCredSaving] = useState(false);
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');

  // Privacy sub-page state
  const [privacyPageOpen, setPrivacyPageOpen] = useState(false);
  const [visibilityDraft, setVisibilityDraft] = useState<AccountVisibility>(
    profile.visibility === 'private' ? 'private' : 'public'
  );
  const [allowedDraft, setAllowedDraft] = useState<string[]>(profile.allowedViewerIds || []);
  const [privacyFilter, setPrivacyFilter] = useState('');
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState('');

  // Delete Account OTP modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteOtpExpected, setDeleteOtpExpected] = useState('');
  const [deleteOtpInput, setDeleteOtpInput] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    setVisibilityDraft(profile.visibility === 'private' ? 'private' : 'public');
    setAllowedDraft(profile.allowedViewerIds || []);
  }, [profile.visibility, profile.allowedViewerIds]);

  useEffect(() => {
    if (!registerOverlayBackHandler) return;
    registerOverlayBackHandler(() => {
      if (deleteModalOpen) {
        setDeleteModalOpen(false);
        return true;
      }
      if (privacyPageOpen) {
        setPrivacyPageOpen(false);
        return true;
      }
      return false;
    });
    return () => registerOverlayBackHandler(null);
  }, [deleteModalOpen, privacyPageOpen, registerOverlayBackHandler]);

  const privacyCandidates = useMemo(() => {
    const q = privacyFilter.trim().toLowerCase();
    return directory
      .filter((m) => m.uid !== profile.uid)
      .filter((m) => {
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.division.toLowerCase().includes(q) ||
          m.company.toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q)
        );
      });
  }, [directory, profile.uid, privacyFilter]);

  const toggleAllowedViewer = (uid: string) => {
    setAllowedDraft((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid].slice(0, 50)
    );
  };

  const handleSavePrivacy = async () => {
    setPrivacySaving(true);
    setPrivacyNotice('');
    try {
      await onUpdateProfile({
        visibility: visibilityDraft,
        allowedViewerIds: visibilityDraft === 'private' ? allowedDraft : [],
      });
      setPrivacyNotice(
        visibilityDraft === 'private'
          ? `Account is now Private (${allowedDraft.length} selected).`
          : 'Account is now Public.'
      );
      setTimeout(() => setPrivacyNotice(''), 4000);
    } finally {
      setPrivacySaving(false);
    }
  };

  const startPhotoLongPress = () => {
    longPressTimerRef.current = window.setTimeout(() => {
      setPhotoMenuOpen(true);
    }, 450);
  };

  const clearPhotoLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    try {
      const guard = await validateAndSanitizeUpload(file, 'image');
      if (!guard.ok) {
        setPhotoError(guard.error || 'Only JPG, PNG, or WebP images are permitted.');
        return;
      }
      const converted = await convertImageFileToWebp(file);
      await onUpdateProfile({ photoUrl: converted.webpDataUrl });
      setPhotoMenuOpen(false);
    } catch {
      setPhotoError('Could not process this image file. Please choose another photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    await onUpdateProfile({ photoUrl: '' });
    setPhotoMenuOpen(false);
  };

  const handleSaveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateOnboardingForm({ name, division, company, phone });
    if (!check.valid) {
      setBioErrors(check.errors);
      return;
    }
    setBioErrors({});
    await onUpdateProfile({
      name: name.trim(),
      division: division.trim(),
      company: company.trim(),
      phone: phone.trim(),
    });
    setEditingBio(false);
    setBioSavedNotice('Profile information saved.');
    setTimeout(() => setBioSavedNotice(''), 3000);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = newEmail.trim();
    if (!PATTERNS.EMAIL.test(trimmedEmail)) {
      setCredError('Please enter a valid email address.');
      return;
    }
    if (!newPassword && trimmedEmail === profile.email) {
      setCredError('Enter a new email or a new password (min 6 characters).');
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setCredError('New password must be at least 6 characters.');
      return;
    }
    setCredError('');
    setCredSaving(true);
    try {
      const result = await onUpdateCredentials({
        newEmail: trimmedEmail !== profile.email ? trimmedEmail : undefined,
        newPassword: newPassword || undefined,
      });
      if (!result.ok) {
        setCredError(result.message);
        return;
      }
      setCredStep('idle');
      setNewPassword('');
      setCredSuccess(result.message);
      setTimeout(() => setCredSuccess(''), 6000);
    } finally {
      setCredSaving(false);
    }
  };

  const handleTriggerResetEmail = async () => {
    setCredError('');
    setCredSaving(true);
    try {
      const result = await onSendResetEmail();
      if (result.ok) {
        setCredSuccess(result.message);
        setTimeout(() => setCredSuccess(''), 6000);
      } else {
        setCredError(result.message);
      }
    } finally {
      setCredSaving(false);
    }
  };

  if (privacyPageOpen) {
    return (
      <div className="flex-1 min-h-screen bg-[#F5F6FA] flex flex-col">
        <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 lg:px-8 py-4 sticky top-0 z-20">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <button
              type="button"
              aria-label="Back to Profile"
              onClick={() => setPrivacyPageOpen(false)}
              className="min-h-[42px] min-w-[42px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Privacy</h1>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-16 animate-content-slide">
          <div className="max-w-3xl mx-auto space-y-5">
            {privacyNotice && (
              <div className="px-4 py-3 rounded-2xl bg-[#EEF1FF] text-[#435DF9] text-xs font-semibold flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{privacyNotice}</span>
              </div>
            )}

            {/* Visibility Mode Selection */}
            <section className="bg-white rounded-3xl border border-slate-200/80 p-6 space-y-3.5">
              <h2 className="text-sm font-bold text-slate-900">Account Visibility</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setVisibilityDraft('public')}
                  className={`px-4 py-3.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-2 ${
                    visibilityDraft === 'public'
                      ? 'border-[#435DF9] bg-[#EEF1FF]/70 ring-2 ring-[#435DF9]/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Globe className="w-4 h-4 text-[#435DF9]" />
                    Public
                  </span>
                  {visibilityDraft === 'public' && (
                    <span className="w-5 h-5 rounded-full bg-[#435DF9] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setVisibilityDraft('private')}
                  className={`px-4 py-3.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-2 ${
                    visibilityDraft === 'private'
                      ? 'border-[#435DF9] bg-[#EEF1FF]/70 ring-2 ring-[#435DF9]/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Lock className="w-4 h-4 text-[#435DF9]" />
                    Private
                  </span>
                  {visibilityDraft === 'private' && (
                    <span className="w-5 h-5 rounded-full bg-[#435DF9] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </button>
              </div>
            </section>

            {/* Allowed Viewers Filter (shown when Private is active) */}
            {visibilityDraft === 'private' && (
              <section className="bg-white rounded-3xl border border-slate-200/80 p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-bold text-slate-900">Who Can See &amp; Chat With You</h2>
                  <span className="px-3 py-1 rounded-full bg-[#EEF1FF] text-[#435DF9] text-xs font-bold shrink-0 tabular-nums">
                    {allowedDraft.length} selected
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={privacyFilter}
                    onChange={(e) => setPrivacyFilter(e.target.value)}
                    placeholder="Filter people by name, division, or company..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-100">
                  {privacyCandidates.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No matching users found.
                    </div>
                  ) : (
                    privacyCandidates.map((member) => {
                      const isAllowed = allowedDraft.includes(member.uid);
                      return (
                        <button
                          key={member.uid}
                          type="button"
                          onClick={() => toggleAllowedViewer(member.uid)}
                          className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                            isAllowed ? 'bg-[#EEF1FF]/50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar src={member.photoUrl} name={member.name} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {member.name}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {member.division}
                                {member.company ? ` · ${member.company}` : ''}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                              isAllowed
                                ? 'bg-[#435DF9] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {isAllowed ? 'Allowed ✓' : 'Select'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>
            )}

            <button
              type="button"
              disabled={privacySaving}
              onClick={() => void handleSavePrivacy()}
              className="w-full min-h-[52px] rounded-2xl bg-[#435DF9] hover:bg-[#3249D6] text-white text-sm font-bold shadow-sm transition-colors disabled:opacity-60"
            >
              {privacySaving ? 'Saving Privacy Settings...' : 'Save Privacy Settings'}
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-screen bg-[#F5F6FA] flex flex-col">
      {/* Header strictly "Profile" with NO subtitle */}
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 lg:px-8 py-4 sticky top-0 z-20">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={onOpenNav}
            className="lg:hidden min-h-[42px] min-w-[42px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Profile</h1>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-16 animate-content-slide">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* 1. Profile Photo Card */}
          <section className="bg-white rounded-3xl border border-slate-200/80 p-6 flex flex-col items-center text-center">
            <div className="relative">
              <Avatar src={profile.photoUrl} name={profile.name} size="xl" className="ring-4 ring-slate-100" />
              <button
                type="button"
                aria-label="Change or remove profile photo"
                onMouseDown={startPhotoLongPress}
                onMouseUp={clearPhotoLongPress}
                onMouseLeave={clearPhotoLongPress}
                onTouchStart={startPhotoLongPress}
                onTouchEnd={clearPhotoLongPress}
                onClick={() => setPhotoMenuOpen((v) => !v)}
                className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#435DF9] hover:bg-[#3249D6] text-white shadow-md flex items-center justify-center border-2 border-white"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </div>

            <h2 className="text-lg font-bold text-slate-900 mt-4">{profile.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {profile.division}
              {profile.company ? ` · ${profile.company}` : ''}
            </p>
            <p className="text-[11px] text-slate-400 mt-2">
              Long press or tap the edit icon to change or remove your photo
            </p>

            {photoError && (
              <p role="alert" className="mt-3 text-xs font-medium text-slate-700 bg-slate-100 px-3.5 py-2 rounded-xl">
                {photoError}
              </p>
            )}

            {/* Clean buttons without icons and with cohesive cobalt + neutral slate palette */}
            {photoMenuOpen && (
              <div className="mt-4 flex items-center gap-2.5 animate-sheet-up">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-[#435DF9] hover:bg-[#3249D6] text-white text-xs font-semibold transition-colors"
                >
                  Change Photo
                </button>
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors"
                >
                  Remove Photo
                </button>
              </div>
            )}
          </section>

          {/* 2. Personal & Division Information Card */}
          <section className="bg-white rounded-3xl border border-slate-200/80 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900">Personal &amp; Division Info</h3>
              {!editingBio && (
                <button
                  type="button"
                  onClick={() => setEditingBio(true)}
                  className="text-xs font-semibold text-[#435DF9] hover:underline"
                >
                  Edit Info
                </button>
              )}
            </div>

            {bioSavedNotice && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#EEF1FF] text-[#435DF9] text-xs font-medium flex items-center gap-2">
                <Check className="w-4 h-4" />
                {bioSavedNotice}
              </div>
            )}

            {editingBio ? (
              <form onSubmit={handleSaveBio} className="space-y-3.5">
                <div>
                  <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-600 mb-1">
                    Name
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                  />
                  {bioErrors.name && <p className="text-xs text-slate-600 font-medium mt-1">{bioErrors.name}</p>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="prof-div" className="block text-xs font-semibold text-slate-600 mb-1">
                      Division
                    </label>
                    <input
                      id="prof-div"
                      type="text"
                      value={division}
                      onChange={(e) => setDivision(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    />
                    {bioErrors.division && (
                      <p className="text-xs text-slate-600 font-medium mt-1">{bioErrors.division}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="prof-company" className="block text-xs font-semibold text-slate-600 mb-1">
                      Company
                    </label>
                    <input
                      id="prof-company"
                      type="text"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="prof-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="prof-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm tabular-nums"
                  />
                  {bioErrors.phone && <p className="text-xs text-slate-600 font-medium mt-1">{bioErrors.phone}</p>}
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingBio(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex justify-between gap-4 min-w-0">
                  <dt className="text-slate-500 shrink-0">Name</dt>
                  <dd className="font-semibold text-slate-900 text-right truncate min-w-0">{profile.name}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4 min-w-0">
                  <dt className="text-slate-500 shrink-0">Division</dt>
                  <dd className="font-semibold text-slate-900 text-right truncate min-w-0">{profile.division}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4 min-w-0">
                  <dt className="text-slate-500 shrink-0">Company</dt>
                  <dd className="font-semibold text-slate-900 text-right truncate min-w-0">{profile.company || '—'}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4 min-w-0">
                  <dt className="text-slate-500 shrink-0">Phone Number</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums text-right truncate min-w-0">
                    {profile.phone}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          {/* 3. Email & Password Card (NO shield icon per annotation) */}
          <section className="bg-white rounded-3xl border border-slate-200/80 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900">Email &amp; Password</h3>
              {credStep === 'idle' && (
                <button
                  type="button"
                  onClick={() => {
                    setNewEmail(profile.email);
                    setNewPassword('');
                    setCredError('');
                    setCredStep('edit');
                  }}
                  className="text-xs font-semibold text-[#435DF9] hover:underline"
                >
                  Edit
                </button>
              )}
            </div>

            {credSuccess && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#EEF1FF] text-[#435DF9] text-xs font-medium flex items-center gap-2">
                <Check className="w-4 h-4" />
                {credSuccess}
              </div>
            )}

            {credStep === 'idle' && (
              <div className="space-y-3">
                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Email</dt>
                    <dd className="font-semibold text-slate-900 text-right truncate">{profile.email}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Password</dt>
                    <dd className="tabular-nums text-slate-600 text-right">••••••••••</dd>
                  </div>
                </dl>
                {credError && <p className="text-xs text-slate-700 font-medium">{credError}</p>}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    disabled={credSaving}
                    onClick={() => void handleTriggerResetEmail()}
                    className="text-xs font-semibold text-[#435DF9] hover:underline disabled:opacity-60"
                  >
                    {credSaving ? 'Sending reset link...' : 'Send password reset link to email'}
                  </button>
                </div>
              </div>
            )}

            {credStep === 'edit' && (
              <form onSubmit={handleSaveCredentials} className="space-y-3.5">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Set or change your password for direct email login, or send a verification link to change your account email.
                </p>
                {credError && <p className="text-xs text-slate-700 font-medium">{credError}</p>}
                <div>
                  <label htmlFor="cred-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="cred-email"
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="cred-pass" className="block text-xs font-semibold text-slate-600 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="cred-pass"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={credSaving}
                    onClick={() => setCredStep('idle')}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={credSaving}
                    className="px-4 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {credSaving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* 4. Privacy Menu Card (opens Privacy sub-page) */}
          <button
            type="button"
            onClick={() => {
              setPrivacyNotice('');
              setPrivacyPageOpen(true);
            }}
            className="w-full bg-white hover:bg-slate-50 rounded-3xl border border-slate-200/80 px-6 py-4 flex items-center justify-between gap-4 text-left transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Privacy</p>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {profile.visibility === 'private'
                  ? `Private · ${(profile.allowedViewerIds || []).length} allowed`
                  : 'Public · Visible to everyone'}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          {/* 5. Plain Log out card with black text */}
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[56px] bg-white hover:bg-slate-50 rounded-3xl border border-slate-200/80 px-6 py-4 text-center text-sm font-bold text-black transition-colors"
          >
            Log out
          </button>

          {/* 6. Delete Account card */}
          <button
            type="button"
            onClick={() => {
              setDeleteOtpExpected(generateOtpCode());
              setDeleteOtpInput('');
              setDeleteError('');
              setDeleteModalOpen(true);
            }}
            className="w-full min-h-[52px] bg-white hover:bg-red-50/70 rounded-3xl border border-red-200/80 px-6 py-3.5 text-center text-sm font-bold text-red-600 transition-colors"
          >
            Delete Account
          </button>
        </div>
      </main>

      {/* Delete Account OTP Confirmation Modal */}
      {deleteModalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 h-[100dvh] z-50 bg-white/75 backdrop-blur-md flex items-end sm:items-center justify-center p-4 touch-none animate-overlay-in"
            onClick={() => !deletingAccount && setDeleteModalOpen(false)}
          >
            <form
              role="dialog"
              aria-modal="true"
              aria-label="Delete Account Confirmation"
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!verifyOtpCode(deleteOtpExpected, deleteOtpInput)) {
                  setDeleteError('Invalid OTP code. Please enter the exact 6-digit code.');
                  return;
                }
                setDeleteError('');
                setDeletingAccount(true);
                try {
                  const res = await onDeleteAccount();
                  if (!res.ok) {
                    setDeleteError(res.error || 'Failed to delete account.');
                  }
                } finally {
                  setDeletingAccount(false);
                }
              }}
              className="w-full max-w-sm bg-white border border-slate-200/80 rounded-3xl p-6 shadow-2xl space-y-4 touch-auto overscroll-contain animate-sheet-up"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-base font-bold text-slate-900">Delete Account</h4>
                <button
                  type="button"
                  disabled={deletingAccount}
                  aria-label="Close delete account modal"
                  onClick={() => setDeleteModalOpen(false)}
                  className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                This permanently deletes your Flow Workspace profile and removes your account from
                the directory. Enter the 6-digit OTP code below to continue.
              </p>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Verification OTP Code</p>
                  <p className="text-xl font-extrabold tracking-[0.22em] text-slate-900 tabular-nums mt-0.5">
                    {deleteOtpExpected}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteOtpExpected(generateOtpCode());
                    setDeleteOtpInput('');
                    setDeleteError('');
                  }}
                  className="text-xs font-semibold text-[#435DF9] hover:underline"
                >
                  New Code
                </button>
              </div>

              {deleteError && (
                <p role="alert" className="text-xs font-medium text-red-600 bg-red-50 px-3.5 py-2 rounded-xl">
                  {deleteError}
                </p>
              )}

              <div>
                <label htmlFor="delete-otp-input" className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Enter 6-Digit OTP
                </label>
                <input
                  id="delete-otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={deleteOtpInput}
                  onChange={(e) => setDeleteOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-center text-base font-bold tracking-[0.25em] tabular-nums text-slate-900 focus:bg-white focus:border-red-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                  className="flex-1 min-h-[46px] rounded-2xl border border-slate-200 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingAccount || deleteOtpInput.length !== 6}
                  className="flex-1 min-h-[46px] rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50 transition-colors"
                >
                  {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
