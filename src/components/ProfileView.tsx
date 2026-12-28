import React, { useRef, useState } from 'react';
import { Check, KeyRound, Mail, Menu, Pencil } from 'lucide-react';
import type { UserProfile } from '../types/workspace';
import { convertImageFileToWebp } from '../utils/mediaUtils';
import { validateAndSanitizeUpload } from '../utils/security';
import { generateOtpCode, PATTERNS, validateOnboardingForm, verifyOtpCode } from '../utils/workspaceLogic';
import { Avatar } from './Avatar';

interface ProfileViewProps {
  profile: UserProfile;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onLogout: () => Promise<void>;
  onOpenNav: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  onUpdateProfile,
  onLogout,
  onOpenNav,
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

  // Email & Password OTP flow
  const [credStep, setCredStep] = useState<'idle' | 'edit' | 'otp'>('idle');
  const [newEmail, setNewEmail] = useState(profile.email);
  const [newPassword, setNewPassword] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [enteredOtp, setEnteredOtp] = useState('');
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');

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

  const handleRequestOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!PATTERNS.EMAIL.test(newEmail.trim())) {
      setCredError('Please enter a valid email address.');
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setCredError('New password must be at least 6 characters.');
      return;
    }
    setCredError('');
    const otp = generateOtpCode();
    setGeneratedOtp(otp);
    setEnteredOtp('');
    setCredStep('otp');
  };

  const handleVerifyAndSaveCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyOtpCode(generatedOtp, enteredOtp)) {
      setCredError('OTP code does not match. Check the 6-digit code sent to your email.');
      return;
    }
    setCredError('');
    await onUpdateProfile({ email: newEmail.trim() });
    setCredStep('idle');
    setNewPassword('');
    setCredSuccess('Email and password settings updated.');
    setTimeout(() => setCredSuccess(''), 4000);
  };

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
            )}

            {credStep === 'edit' && (
              <form onSubmit={handleRequestOtp} className="space-y-3.5">
                {credError && <p className="text-xs text-slate-700 font-medium">{credError}</p>}
                <div>
                  <label htmlFor="cred-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    New Email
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
                    onClick={() => setCredStep('idle')}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold"
                  >
                    Send OTP Code
                  </button>
                </div>
              </form>
            )}

            {credStep === 'otp' && (
              <form onSubmit={handleVerifyAndSaveCreds} className="space-y-3.5">
                <div className="p-3.5 rounded-2xl bg-[#EEF1FF] text-slate-800 text-xs leading-relaxed">
                  A 6-digit verification code was sent to <span className="font-semibold">{newEmail}</span>.
                  <span className="block mt-1 tabular-nums text-[#435DF9] font-bold">
                    Demo OTP Code: {generatedOtp}
                  </span>
                </div>
                {credError && <p className="text-xs text-slate-700 font-medium">{credError}</p>}
                <div>
                  <label htmlFor="cred-otp" className="block text-xs font-semibold text-slate-600 mb-1">
                    Enter OTP Code
                  </label>
                  <input
                    id="cred-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={enteredOtp}
                    onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit OTP code"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm tabular-nums tracking-widest"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCredStep('edit')}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-[#435DF9] text-white text-xs font-semibold"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* 4. Plain Log out card with black text */}
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[56px] bg-white hover:bg-slate-50 rounded-3xl border border-slate-200/80 px-6 py-4 text-center text-sm font-bold text-black transition-colors"
          >
            Log out
          </button>
        </div>
      </main>
    </div>
  );
};
