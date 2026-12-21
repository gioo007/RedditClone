import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
  const { logout } = useAuth();
  const { activeUser, isAuthenticated, updateCurrentProfile, updateNotificationPref, pushToast } =
    useHive();
  const { prefs, updatePrefs, updateSoundPref, updatePrivacyPref, resetPrefs } = usePreferences();
  const notificationPrefs = {
    replies: true,
    upvotes: true,
    mentions: true,
    ...activeUser?.notificationPrefs,
  };

  const initialTab = SETTINGS_TABS.some((t) => t.id === searchParams.get('tab'))
    ? searchParams.get('tab')
    : isAuthenticated
      ? 'profile'
      : 'appearance';
  const [activeTab, setActiveTab] = useState(initialTab);

  // Profile form
  const [displayName, setDisplayName] = useState(activeUser?.displayName || '');
  const [bio, setBio] = useState(activeUser?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(activeUser?.avatarUrl || '');
  const [bannerUrl, setBannerUrl] = useState(activeUser?.bannerUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setDisplayName(activeUser?.displayName || '');
    setBio(activeUser?.bio || '');
    setAvatarUrl(activeUser?.avatarUrl || '');
    setBannerUrl(activeUser?.bannerUrl || '');
  }, [activeUser?.displayName, activeUser?.bio, activeUser?.avatarUrl, activeUser?.bannerUrl]);

  function selectTab(tabId) {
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
            className="flex gap-1 overflow-x-auto rounded-2xl border border-hive-border bg-hive-surface p-2 md:flex-col"
          >
            {SETTINGS_TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition md:text-sm ${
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

              <div className="space-y-4 rounded-2xl border border-hive-border bg-hive-surface p-5 opacity-80 shadow-hive sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-hive-ink">Password & Security</h2>
                    <p className="text-xs text-hive-muted">
                      Self-service password updates are not yet available through the API.
                    </p>
                  </div>
                  <span className="rounded-full bg-hive-recessed px-2.5 py-0.5 text-[11px] font-bold text-hive-muted">
                    Coming soon
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="cur-pw" className="text-xs font-bold text-hive-muted">
                      Current Password
                    </label>
                    <input
                      id="cur-pw"
                      type="password"
                      disabled
                      placeholder="Unavailable"
                      className="mt-1 h-10 w-full cursor-not-allowed rounded-xl border border-hive-border bg-hive-recessed/70 px-3 text-sm text-hive-muted"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-pw" className="text-xs font-bold text-hive-muted">
                      New Password
                    </label>
                    <input
                      id="new-pw"
                      type="password"
                      disabled
                      placeholder="Unavailable"
                      className="mt-1 h-10 w-full cursor-not-allowed rounded-xl border border-hive-border bg-hive-recessed/70 px-3 text-sm text-hive-muted"
                    />
                  </div>
                  <div>
                    <label htmlFor="conf-pw" className="text-xs font-bold text-hive-muted">
                      Confirm Password
                    </label>
                    <input
                      id="conf-pw"
                      type="password"
                      disabled
                      placeholder="Unavailable"
                      className="mt-1 h-10 w-full cursor-not-allowed rounded-xl border border-hive-border bg-hive-recessed/70 px-3 text-sm text-hive-muted"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled
                    className="cursor-not-allowed rounded-full bg-hive-recessed px-5 py-2 text-xs font-bold text-hive-muted"
                  >
                    Update Password (Unavailable)
                  </button>
                </div>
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
                      if (v) soundPlayer.play('notification');
                    }}
                  />
                  <ToggleRow
                    id="sound-chat"
                    title="Chat sound"
                    description="Play a short sound for new messages, except in the chat you are reading."
                    checked={prefs.sounds.chat}
                    onChange={(v) => {
                      updateSoundPref('chat', v);
                      if (v) soundPlayer.play('chat');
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
