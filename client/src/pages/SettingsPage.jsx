import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/index.js';
import HexAvatar from '../components/HexAvatar.jsx';
import {
  BellIcon,
  LogOutIcon,
  MoonIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
  UserIcon,
} from '../components/Icons.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { soundPlayer } from '../utils/sounds.js';

function ToggleRow({ id, title, description, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5">
      <div>
        <label htmlFor={id} className="block text-sm font-bold text-hive-ink">
          {title}
        </label>
        <p className="mt-0.5 text-xs leading-relaxed text-hive-muted">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-hive-honey' : 'bg-hive-borderStrong'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

const SETTINGS_TABS = [
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'account', label: 'Account', icon: ShieldIcon },
  { id: 'appearance', label: 'Appearance & Feed', icon: SettingsIcon },
  { id: 'notifications', label: 'Notifications & Privacy', icon: BellIcon },
];

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { logout, applySession, isLoading: authLoading } = useAuth();
  const { activeUser, isAuthenticated, updateCurrentProfile, updateNotificationPref, pushToast } =
    useHive();
  const { prefs, updatePrefs, updateSoundPref, updatePrivacyPref, resetPrefs } = usePreferences();
  const notificationPrefs = {
    replies: true,
    upvotes: true,
    mentions: true,
    ...activeUser?.notificationPrefs,
  };

  const tabParam = searchParams.get('tab');
  const validTabParam = SETTINGS_TABS.some((t) => t.id === tabParam) ? tabParam : null;
  const [activeTab, setActiveTab] = useState(
    validTabParam || (isAuthenticated ? 'profile' : 'appearance')
  );
  const [hasPickedTab, setHasPickedTab] = useState(Boolean(validTabParam));

  useEffect(() => {
    if (validTabParam) {
      setActiveTab(validTabParam);
      setHasPickedTab(true);
    }
  }, [validTabParam]);

  useEffect(() => {
    if (!authLoading && !validTabParam && !hasPickedTab) {
      setActiveTab(isAuthenticated ? 'profile' : 'appearance');
    }
  }, [authLoading, isAuthenticated, validTabParam, hasPickedTab]);

  // Profile form
  const [displayName, setDisplayName] = useState(activeUser?.displayName || '');
  const [bio, setBio] = useState(activeUser?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(activeUser?.avatarUrl || '');
  const [bannerUrl, setBannerUrl] = useState(activeUser?.bannerUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password (6-digit email verification code flow)
  const [pwStep, setPwStep] = useState('idle'); // 'idle' | 'code' | 'password'
  const [pwMaskedEmail, setPwMaskedEmail] = useState('');
  const [pwCode, setPwCode] = useState('');
  const [pwResetToken, setPwResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwCooldown, setPwCooldown] = useState(0);

  useEffect(() => {
    if (pwCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setPwCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [pwCooldown]);

  function resetPasswordFlow() {
    setPwStep('idle');
    setPwCode('');
    setPwResetToken('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPwError('');
  }

  useEffect(() => {
    resetPasswordFlow();
    setPwMaskedEmail('');
    setPwCooldown(0);
  }, [activeUser?._id]);

  async function handleSendPasswordCode() {
    setPwBusy(true);
    setPwError('');
    try {
      const res = await api.auth.requestChangePasswordCode();
      setPwMaskedEmail(res?.data?.maskedEmail || activeUser?.email || 'your email');
      setPwStep('code');
      setPwCooldown(30);
      pushToast('Verification code sent to your email');
    } catch (err) {
      setPwError(err?.message || 'Could not send verification code right now.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleVerifyPasswordCode(event) {
    event.preventDefault();
    const digits = pwCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setPwError('Enter the 6-digit verification code from your email.');
      return;
    }

    setPwBusy(true);
    setPwError('');
    try {
      const res = await api.auth.verifyChangePasswordCode(digits);
      setPwResetToken(res.data.resetToken);
      setPwStep('password');
    } catch (err) {
      setPwError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleConfirmPasswordChange(event) {
    event.preventDefault();
    const len = Array.from(newPassword).length;
    if (len < 12) {
      setPwError(`Enter ${12 - len} more characters for your new password.`);
      return;
    }
    if (len > 128) {
      setPwError('Use no more than 128 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('Passwords do not match.');
      return;
    }

    setPwBusy(true);
    setPwError('');
    try {
      const res = await api.auth.confirmChangePassword(pwResetToken, newPassword);
      applySession(res.data);
      resetPasswordFlow();
      pushToast('Password updated — other sessions have been signed out');
    } catch (err) {
      setPwError(err?.message || 'Could not update password. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  useEffect(() => {
    setDisplayName(activeUser?.displayName || '');
    setBio(activeUser?.bio || '');
    setAvatarUrl(activeUser?.avatarUrl || '');
    setBannerUrl(activeUser?.bannerUrl || '');
  }, [activeUser?.displayName, activeUser?.bio, activeUser?.avatarUrl, activeUser?.bannerUrl]);

  function selectTab(tabId) {
    setHasPickedTab(true);
    setActiveTab(tabId);
    setSearchParams({ tab: tabId });
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    try {
      await updateCurrentProfile({
        displayName: displayName.trim(),
        bio: bio.trim(),
        avatarUrl: avatarUrl.trim(),
        bannerUrl: bannerUrl.trim(),
      });
    } catch (err) {
      pushToast(err.message || 'Could not save profile changes', 'danger');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSignOut() {
    await logout();
    pushToast('Signed out of HivePost');
    navigate('/');
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-hive-ink">Settings & Account</h1>
        <p className="mt-0.5 text-sm text-hive-muted">
          Manage your HivePost profile, account security, feed display, and privacy controls.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
        {/* Settings Navigation */}
        <aside className="md:col-span-4 lg:col-span-3">
          <nav
            aria-label="Settings sections"
            className="no-scrollbar flex gap-1 overflow-x-auto overscroll-contain rounded-2xl border border-hive-border bg-hive-surface p-1.5 md:flex-col md:p-2"
          >
            {SETTINGS_TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-left text-xs font-bold transition active:scale-95 md:gap-2.5 md:py-2.5 md:text-sm ${
                  activeTab === id
                    ? 'bg-hive-nectar text-hive-honey'
                    : 'text-hive-secondary hover:bg-hive-recessed hover:text-hive-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Active Panel */}
        <section className="md:col-span-8 lg:col-span-9">
          {activeTab === 'profile' &&
            (isAuthenticated && activeUser ? (
              <form
                onSubmit={handleSaveProfile}
                className="space-y-5 rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6"
              >
                <div className="flex items-center justify-between gap-4 border-b border-hive-border pb-4">
                  <div className="flex items-center gap-3.5">
                    <HexAvatar
                      name={displayName || activeUser.username}
                      src={avatarUrl}
                      size="lg"
                    />
                    <div>
                      <h2 className="text-base font-extrabold text-hive-ink">Public Profile</h2>
                      <p className="text-xs text-hive-muted">
                        Shown across hives, posts, and comments for u/{activeUser.username}.
                      </p>
                    </div>
                  </div>
                  <Link
                    to={`/u/${activeUser.username}`}
                    className="hidden rounded-full border border-hive-border px-3.5 py-1.5 text-xs font-bold text-hive-ink hover:bg-hive-recessed sm:inline-block"
                  >
                    View Profile
                  </Link>
                </div>

                <div>
                  <label htmlFor="pref-display-name" className="text-sm font-bold text-hive-ink">
                    Display Name
                  </label>
                  <input
                    id="pref-display-name"
                    type="text"
                    maxLength={50}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="How your name appears in threads"
                    className="mt-1.5 h-11 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="pref-bio" className="text-sm font-bold text-hive-ink">
                      Bio
                    </label>
                    <span className="tabular-nums text-xs text-hive-muted">{bio.length}/500</span>
                  </div>
                  <textarea
                    id="pref-bio"
                    rows={4}
                    maxLength={500}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Tell fellow hive members what you build, collect, or care about…"
                    className="mt-1.5 w-full rounded-xl border border-hive-border bg-hive-elevated p-3.5 text-sm leading-relaxed text-hive-ink focus:border-hive-honey focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pref-avatar" className="text-sm font-bold text-hive-ink">
                      Avatar Image URL
                    </label>
                    <input
                      id="pref-avatar"
                      type="url"
                      value={avatarUrl}
                      onChange={(e) => setAvatarUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1.5 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="pref-banner" className="text-sm font-bold text-hive-ink">
                      Banner Image URL
                    </label>
                    <input
                      id="pref-banner"
                      type="url"
                      value={bannerUrl}
                      onChange={(e) => setBannerUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1.5 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end border-t border-hive-border pt-4">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="rounded-full bg-hive-honey px-6 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                  >
                    {savingProfile ? 'Saving…' : 'Save Profile'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-2xl border border-hive-border bg-hive-surface p-8 text-center shadow-hive">
                <h2 className="text-base font-extrabold text-hive-ink">
                  Sign in to edit your profile
                </h2>
                <p className="mt-1 text-xs text-hive-muted">
                  Profile updates are saved to your HivePost account.
                </p>
                <div className="mt-4 flex justify-center gap-2.5">
                  <Link
                    to="/login"
                    className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
                  >
                    Sign In
                  </Link>
                  <Link
                    to="/signup"
                    className="rounded-full border border-hive-border px-5 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
                  >
                    Create Account
                  </Link>
                </div>
              </div>
            ))}

          {activeTab === 'account' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-hive-ink">Account Identity</h2>
                    <p className="text-xs text-hive-muted">
                      Credentials and active session status for your HivePost account.
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      isAuthenticated
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-hive-recessed text-hive-muted'
                    }`}
                  >
                    {isAuthenticated ? 'Signed In' : 'Signed Out'}
                  </span>
                </div>

                {isAuthenticated && activeUser ? (
                  <dl className="mt-4 divide-y divide-hive-border text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <dt className="font-semibold text-hive-muted">Username</dt>
                      <dd className="font-bold text-hive-ink">u/{activeUser.username}</dd>
                    </div>
                    {activeUser.email && (
                      <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <dt className="font-semibold text-hive-muted">Email</dt>
                        <dd className="font-semibold text-hive-ink">{activeUser.email}</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <p className="mt-4 text-xs text-hive-muted">
                    You are currently browsing as a guest. Sign in or create an account to post,
                    comment, and vote.
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2.5 border-t border-hive-border pt-4">
                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="inline-flex items-center gap-2 rounded-full border border-red-200 px-4 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/40"
                    >
                      <LogOutIcon className="h-4 w-4" />
                      <span>Sign Out of HivePost</span>
                    </button>
                  ) : (
                    <>
                      <Link
                        to="/login"
                        className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]"
                      >
                        Sign In
                      </Link>
                      <Link
                        to="/signup"
                        className="rounded-full border border-hive-border px-5 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
                      >
                        Create New Account
                      </Link>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-4 rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
                <div>
                  <h2 className="text-base font-extrabold text-hive-ink">Password & Security</h2>
                  <p className="text-xs text-hive-muted">
                    Verify your email with a 6-digit code before setting a new password.
                  </p>
                </div>

                {!isAuthenticated || !activeUser ? (
                  <p className="text-xs text-hive-muted">
                    <Link to="/login" className="font-bold text-hive-honey hover:underline">
                      Sign in
                    </Link>{' '}
                    to change your password, or use{' '}
                    <Link
                      to="/forgot-password"
                      className="font-bold text-hive-honey hover:underline"
                    >
                      Forgot password
                    </Link>{' '}
                    if you&apos;re locked out.
                  </p>
                ) : pwStep === 'idle' ? (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-hive-secondary">
                      We&apos;ll send a 6-digit code to{' '}
                      <span className="font-bold text-hive-ink">{activeUser.email}</span>. Once
                      verified, you can choose your new password.
                    </p>
                    {pwError && (
                      <p role="alert" className="text-xs font-semibold text-red-600">
                        {pwError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={pwBusy}
                      onClick={handleSendPasswordCode}
                      className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                    >
                      {pwBusy ? 'Sending code…' : 'Send 6-Digit Code'}
                    </button>
                  </div>
                ) : pwStep === 'code' ? (
                  <form onSubmit={handleVerifyPasswordCode} className="space-y-3">
                    <p className="text-xs text-hive-secondary">
                      Enter the 6-digit code sent to{' '}
                      <span className="font-bold text-hive-ink">{pwMaskedEmail}</span>.
                    </p>
                    <div className="max-w-xs">
                      <label htmlFor="settings-pw-code" className="text-xs font-bold text-hive-ink">
                        Verification Code
                      </label>
                      <input
                        id="settings-pw-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        autoFocus
                        value={pwCode}
                        onChange={(e) => {
                          setPwCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          setPwError('');
                        }}
                        placeholder="000000"
                        className="mt-1 h-11 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-center font-mono text-lg font-bold tracking-[0.4em] text-hive-ink focus:border-hive-honey focus:outline-none"
                      />
                    </div>
                    {pwError && (
                      <p role="alert" className="text-xs font-semibold text-red-600">
                        {pwError}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={pwBusy || pwCode.length !== 6}
                        className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                      >
                        {pwBusy ? 'Verifying…' : 'Verify Code'}
                      </button>
                      <button
                        type="button"
                        disabled={pwBusy || pwCooldown > 0}
                        onClick={handleSendPasswordCode}
                        className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary hover:bg-hive-recessed disabled:opacity-50"
                      >
                        {pwCooldown > 0 ? `Resend in ${pwCooldown}s` : 'Resend Code'}
                      </button>
                      <button
                        type="button"
                        onClick={resetPasswordFlow}
                        className="rounded-full px-3 py-2 text-xs font-bold text-hive-muted hover:text-hive-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmPasswordChange} className="space-y-4">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Code verified. Enter your new password below.
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="new-pw" className="text-xs font-bold text-hive-ink">
                          New Password
                        </label>
                        <input
                          id="new-pw"
                          type="password"
                          autoComplete="new-password"
                          maxLength={128}
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPwError('');
                          }}
                          placeholder="At least 12 characters"
                          className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="conf-pw" className="text-xs font-bold text-hive-ink">
                          Confirm New Password
                        </label>
                        <input
                          id="conf-pw"
                          type="password"
                          autoComplete="new-password"
                          maxLength={128}
                          value={confirmNewPassword}
                          onChange={(e) => {
                            setConfirmNewPassword(e.target.value);
                            setPwError('');
                          }}
                          placeholder="Repeat new password"
                          className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                        />
                      </div>
                    </div>
                    {pwError && (
                      <p role="alert" className="text-xs font-semibold text-red-600">
                        {pwError}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={pwBusy}
                        className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
                      >
                        {pwBusy ? 'Updating…' : 'Update Password'}
                      </button>
                      <button
                        type="button"
                        onClick={resetPasswordFlow}
                        className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary hover:bg-hive-recessed"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className="space-y-6 rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
              <div>
                <h2 className="text-base font-extrabold text-hive-ink">Theme</h2>
                <p className="text-xs text-hive-muted">
                  Choose the HivePost palette that feels best for your lighting.
                </p>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => updatePrefs({ theme: 'light' })}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                      prefs.theme === 'light'
                        ? 'border-hive-honey bg-hive-nectarSoft ring-2 ring-hive-honey/25'
                        : 'border-hive-border bg-hive-elevated hover:border-hive-borderStrong'
                    }`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFC933] text-[#1F170E]">
                      <SunIcon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-extrabold text-hive-ink">Golden Comb</p>
                      <p className="text-xs text-hive-muted">Warm beeswax & amber light mode</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updatePrefs({ theme: 'dark' })}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                      prefs.theme === 'dark'
                        ? 'border-hive-honey bg-hive-nectarSoft ring-2 ring-hive-honey/25'
                        : 'border-hive-border bg-hive-elevated hover:border-hive-borderStrong'
                    }`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1F170E] text-[#FFC933]">
                      <MoonIcon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-extrabold text-hive-ink">Midnight Hive</p>
                      <p className="text-xs text-hive-muted">Deep roasted charcoal & honey glow</p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-hive-border pt-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="pref-density" className="text-sm font-bold text-hive-ink">
                    Feed Density
                  </label>
                  <select
                    id="pref-density"
                    value={prefs.density}
                    onChange={(e) => updatePrefs({ density: e.target.value })}
                    className="mt-1.5 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                  >
                    <option value="comfortable">Comfortable Cards</option>
                    <option value="compact">Compact Rows</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pref-sort" className="text-sm font-bold text-hive-ink">
                    Default Feed Sort
                  </label>
                  <select
                    id="pref-sort"
                    value={prefs.defaultSort}
                    onChange={(e) => updatePrefs({ defaultSort: e.target.value })}
                    className="mt-1.5 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
                  >
                    <option value="best">For You (Dynamic)</option>
                    <option value="new">New</option>
                    <option value="top">Top Nectar</option>
                  </select>
                </div>
              </div>

              <div className="border-t border-hive-border pt-2">
                <ToggleRow
                  id="toggle-ai-summary"
                  title="Show Nectar AI Summary button"
                  description="Display the quick AI thread summary control on post cards in your feed."
                  checked={prefs.showAiSummaries}
                  onChange={(val) => updatePrefs({ showAiSummaries: val })}
                />
              </div>

              <div className="flex justify-end border-t border-hive-border pt-4">
                <button
                  type="button"
                  onClick={() => {
                    resetPrefs();
                    pushToast('Preferences restored to defaults');
                  }}
                  className="rounded-full border border-hive-border px-4 py-1.5 text-xs font-bold text-hive-secondary hover:bg-hive-recessed hover:text-hive-ink"
                >
                  Reset Defaults
                </button>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
                <h2 className="text-base font-extrabold text-hive-ink">Buzz Notifications</h2>
                <p className="mt-0.5 text-xs text-hive-muted">
                  Choose which hive interactions show up in your notifications tray.
                </p>
                {!isAuthenticated && (
                  <p className="mt-3 text-sm text-hive-secondary">
                    <Link to="/login" className="font-bold text-hive-honey hover:underline">
                      Sign in
                    </Link>{' '}
                    to choose your notifications.
                  </p>
                )}
                {isAuthenticated && (
                  <div className="mt-3 divide-y divide-hive-border">
                    <ToggleRow
                      id="notif-replies"
                      title="Comment Replies"
                      description="Notify me when someone replies to my posts or comments."
                      checked={notificationPrefs.replies}
                      onChange={(v) => updateNotificationPref('replies', v)}
                    />
                    <ToggleRow
                      id="notif-upvotes"
                      title="Nectar Milestones"
                      description="Celebrate when your posts reach upvote milestones."
                      checked={notificationPrefs.upvotes}
                      onChange={(v) => updateNotificationPref('upvotes', v)}
                    />
                    <ToggleRow
                      id="notif-mentions"
                      title="Username Mentions"
                      description="Alert me whenever someone tags u/username in a thread."
                      checked={notificationPrefs.mentions}
                      onChange={(v) => updateNotificationPref('mentions', v)}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
                <h2 className="text-base font-extrabold text-hive-ink">Sounds</h2>
                <p className="mt-0.5 text-xs text-hive-muted">
                  Saved in this browser. Turn one on to hear it.
                </p>
                <div className="mt-2 divide-y divide-hive-border">
                  <ToggleRow
                    id="sound-notifications"
                    title="Notification sound"
                    description="Play a bell when a new notification arrives."
                    checked={prefs.sounds.notifications}
                    onChange={(v) => {
                      updateSoundPref('notifications', v);
                      if (v) {
                        soundPlayer.unlock();
                        if (!soundPlayer.play('notification')) {
                          window.setTimeout(() => soundPlayer.play('notification'), 50);
                        }
                      }
                    }}
                  />
                  <ToggleRow
                    id="sound-chat"
                    title="Chat sound"
                    description="Play a short sound for new messages, except in the chat you are reading."
                    checked={prefs.sounds.chat}
                    onChange={(v) => {
                      updateSoundPref('chat', v);
                      if (v) {
                        soundPlayer.unlock();
                        if (!soundPlayer.play('chat')) {
                          window.setTimeout(() => soundPlayer.play('chat'), 50);
                        }
                      }
                    }}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive sm:p-6">
                <h2 className="text-base font-extrabold text-hive-ink">Privacy</h2>
                <div className="mt-2 divide-y divide-hive-border">
                  <ToggleRow
                    id="priv-online"
                    title="Show active status"
                    description="Let hive members see when you are currently active."
                    checked={prefs.privacy.showOnlineStatus}
                    onChange={(v) => updatePrivacyPref('showOnlineStatus', v)}
                  />
                  <ToggleRow
                    id="priv-discover"
                    title="Allow profile discovery in Search"
                    description="Include your profile when people search for members on HivePost."
                    checked={prefs.privacy.allowProfileDiscovery}
                    onChange={(v) => updatePrivacyPref('allowProfileDiscovery', v)}
                  />
                  <ToggleRow
                    id="priv-nectar"
                    title="Show Nectar totals on Profile"
                    description="Display your post and comment nectar breakdown on your profile header."
                    checked={prefs.privacy.showNectarOnProfile}
                    onChange={(v) => updatePrivacyPref('showNectarOnProfile', v)}
                  />
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
