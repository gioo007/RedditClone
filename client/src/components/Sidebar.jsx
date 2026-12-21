import { useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import HexAvatar from './HexAvatar.jsx';
import {
  BookmarkIcon,
  CloseIcon,
  CompassIcon,
  FeedbackIcon,
  FlameIcon,
  HomeIcon,
  MoonIcon,
  PlusIcon,
  SettingsIcon,
  SunIcon,
  UserIcon,
} from './Icons.jsx';

function SidebarLink({ to, icon, label, end = false, onClick }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition ${
          isActive
            ? 'bg-hive-nectar text-hive-honey'
            : 'text-hive-secondary hover:bg-hive-recessed hover:text-hive-ink'
        }`
      }
    >
      {icon}
      <span className="truncate">{label}</span>
    </NavLink>
  );
}

export default function Sidebar({ mobileOpen, onCloseMobile, onOpenFeedback }) {
  const { pathname } = useLocation();
  const prevPathnameRef = useRef(pathname);
  const { communities, activeUser, isAuthenticated } = useHive();
  const { prefs, toggleTheme } = usePreferences();
  const joinedHives = isAuthenticated ? communities.filter((c) => c.isMember) : [];

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onCloseMobile?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (mobileOpen) onCloseMobile?.();
    }
  }, [pathname, mobileOpen, onCloseMobile]);

  const navContent = (
    <nav aria-label="Primary navigation" className="flex h-full flex-col gap-5 px-3 py-4">
      <div className="space-y-1">
        <SidebarLink
          to="/"
          end
          icon={<HomeIcon className="h-[18px] w-[18px] shrink-0" />}
          label="Home Feed"
          onClick={onCloseMobile}
        />
        <SidebarLink
          to="/popular"
          icon={<FlameIcon className="h-[18px] w-[18px] shrink-0" />}
          label="Popular"
          onClick={onCloseMobile}
        />
        <SidebarLink
          to="/explore"
          icon={<CompassIcon className="h-[18px] w-[18px] shrink-0" />}
          label="Explore Hives"
          onClick={onCloseMobile}
        />
        <SidebarLink
          to="/saved"
          icon={<BookmarkIcon className="h-[18px] w-[18px] shrink-0" />}
          label="Saved Posts"
          onClick={onCloseMobile}
        />
      </div>

      <div className="border-t border-hive-border pt-4">
        <div className="mb-2 flex items-center justify-between px-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-hive-muted">
            My Hives
          </span>
          <Link
            to="/explore?create=1"
            onClick={onCloseMobile}
            aria-label="Create a new hive"
            className="flex h-6 w-6 items-center justify-center rounded-md text-hive-muted transition hover:bg-hive-nectar hover:text-hive-honey"
          >
            <PlusIcon className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="space-y-1">
          {!isAuthenticated ? (
            <p className="px-3 py-1.5 text-xs text-hive-muted">
              <Link
                to="/login"
                onClick={onCloseMobile}
                className="font-bold text-hive-honey hover:underline"
              >
                Sign in
              </Link>{' '}
              to pin your joined hives here.
            </p>
          ) : joinedHives.length === 0 ? (
            <p className="px-3 py-1.5 text-xs text-hive-muted">
              Join a hive in Explore to pin it here.
            </p>
          ) : (
            joinedHives.map((hive) => (
              <NavLink
                key={hive._id}
                to={`/h/${hive.name}`}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-hive-nectar font-bold text-hive-honey'
                      : 'text-hive-secondary hover:bg-hive-recessed hover:text-hive-ink'
                  }`
                }
              >
                <HexAvatar
                  name={hive.name}
                  src={hive.iconUrl}
                  size="xs"
                  accent={hive.accentColor}
                />
                <span className="truncate">h/{hive.name}</span>
              </NavLink>
            ))
          )}
        </div>
      </div>

      <div className="mt-auto space-y-1 border-t border-hive-border pt-4">
        {isAuthenticated && activeUser ? (
          <SidebarLink
            to={`/u/${activeUser.username}`}
            icon={<UserIcon className="h-[18px] w-[18px] shrink-0" />}
            label="Profile"
            onClick={onCloseMobile}
          />
        ) : (
          <SidebarLink
            to="/login"
            icon={<UserIcon className="h-[18px] w-[18px] shrink-0" />}
            label="Sign In"
            onClick={onCloseMobile}
          />
        )}
        <SidebarLink
          to="/settings"
          icon={<SettingsIcon className="h-[18px] w-[18px] shrink-0" />}
          label="Settings"
          onClick={onCloseMobile}
        />
        <button
          type="button"
          onClick={toggleTheme}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold text-hive-secondary transition active:scale-[0.98] hover:bg-hive-recessed hover:text-hive-ink sm:hidden"
        >
          {prefs.theme === 'dark' ? (
            <SunIcon className="h-[18px] w-[18px] shrink-0 text-hive-gold" />
          ) : (
            <MoonIcon className="h-[18px] w-[18px] shrink-0" />
          )}
          <span className="truncate">{prefs.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
        {onOpenFeedback && (
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenFeedback();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink"
          >
            <FeedbackIcon className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">Send Feedback</span>
          </button>
        )}
      </div>
    </nav>
  );

  return (
    <>
      {/* Desktop persistent rail */}
      <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 overflow-y-auto overscroll-contain border-r border-hive-border bg-hive-surface/75 lg:block">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 flex h-[100dvh] w-72 max-w-[82vw] flex-col border-r border-hive-border bg-hive-surface pt-[env(safe-area-inset-top,0px)] shadow-hivePop">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-hive-border px-4">
              <span className="text-base font-extrabold tracking-tight text-hive-ink">
                Hive<span className="text-hive-honey">Post</span>
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close menu"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-hive-muted transition active:scale-95 hover:bg-hive-recessed hover:text-hive-ink"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
              {navContent}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
