import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import SearchHistory from './SearchHistory.jsx';
import { searchHistoryApi } from '../api/searchHistoryApi.js';
import { socialService } from '../api/socialService.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useChat } from '../context/ChatContext.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { formatCompact, formatTimeAgo } from '../utils/formatters.js';
import { notificationLink, notificationText } from '../utils/notifications.js';
import HexAvatar from './HexAvatar.jsx';
import {
  BellIcon,
  BookmarkIcon,
  ChatIcon,
  ChevronDownIcon,
  CloseIcon,
  FeedbackIcon,
  HiveLogoMark,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  TrophyIcon,
  UserIcon,
} from './Icons.jsx';

export default function Navbar({ onOpenMobileMenu, onOpenFeedback }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const {
    communities,
    activeUser,
    isAuthenticated,
    notifications,
    unreadCount,
    hasOlderNotifications,
    loadingOlderNotifications,
    loadOlderNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    pushToast,
  } = useHive();
  const { prefs, toggleTheme } = usePreferences();
  const { enabled: chatEnabled, unread: chatUnread } = useChat();
  const chatBadge = chatUnread.chats + chatUnread.requests;

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [liveResults, setLiveResults] = useState({ communities: [], users: [], posts: [] });
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const searchInputRef = useRef(null);
  const mobileSearchInputRef = useRef(null);
  const searchBoxRef = useRef(null);
  const mobileSearchBoxRef = useRef(null);
  const notifRef = useRef(null);
  const accountRef = useRef(null);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (
        event.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'Escape') {
        setSearchFocused(false);
        setMobileSearchOpen(false);
        setNotifOpen(false);
        setAccountOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(event) {
      const inDesktopSearch = searchBoxRef.current?.contains(event.target);
      const inMobileSearch = mobileSearchBoxRef.current?.contains(event.target);
      if (!inDesktopSearch && !inMobileSearch) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(event.target)) {
        setAccountOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed) {
      setLiveResults({ communities: [], users: [], posts: [] });
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await socialService.search(
          { q: trimmed, type: 'all', limit: 4 },
          { signal: controller.signal }
        );
        if (!controller.signal.aborted) {
          setLiveResults({
            communities: res?.data?.communities || [],
            users: res?.data?.users || [],
            posts: res?.data?.posts || [],
          });
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setLiveResults({ communities: [], users: [], posts: [] });
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const lower = trimmed.toLowerCase();
  const matchedHives =
    liveResults.communities.length > 0
      ? liveResults.communities.slice(0, 3)
      : lower
        ? communities
            .filter(
              (c) =>
                c.name.toLowerCase().includes(lower) ||
                (c.title || '').toLowerCase().includes(lower)
            )
            .slice(0, 3)
        : [];
  const matchedUsers = liveResults.users.slice(0, 3);
  const matchedPosts = liveResults.posts.slice(0, 3);

  function handleSearchSubmit(event) {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    if (isAuthenticated) {
      searchHistoryApi.save(cleaned).catch(() => {
        console.error('Could not save search history');
      });
    }
    setSearchFocused(false);
    setMobileSearchOpen(false);
    navigate(`/search?q=${encodeURIComponent(cleaned)}`);
  }

  function handleSelectHistory(selectedQuery) {
    setQuery(selectedQuery);
    setSearchFocused(false);
    setMobileSearchOpen(false);
    if (isAuthenticated) {
      searchHistoryApi.save(selectedQuery).catch(() => {
        console.error('Could not update search history');
      });
    }
    navigate(`/search?q=${encodeURIComponent(selectedQuery)}`);
  }

  async function handleLogout() {
    setAccountOpen(false);
    await logout();
    pushToast('Signed out of HivePost');
    navigate('/');
  }

  const totalNectar = (activeUser?.karma?.post || 0) + (activeUser?.karma?.comment || 0);

  const searchDropdownContent = searchFocused && trimmed && (
    <div className="max-h-[65dvh] overflow-y-auto overscroll-contain rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop">
      {matchedHives.length > 0 && (
        <div className="border-b border-hive-border/70 p-2">
          <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-hive-muted">
            Hives
          </div>
          {matchedHives.map((hive) => (
            <Link
              key={hive._id}
              to={`/h/${hive.name}`}
              onClick={() => {
                setSearchFocused(false);
                setMobileSearchOpen(false);
              }}
              className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm transition hover:bg-hive-nectarSoft"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <HexAvatar name={hive.name} src={hive.iconUrl} size="xs" />
                <span className="truncate font-bold text-hive-ink">h/{hive.name}</span>
                <span className="hidden truncate text-xs text-hive-muted sm:inline">
                  {hive.title}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-xs text-hive-muted">
                {formatCompact(hive.memberCount)} bees
              </span>
            </Link>
          ))}
        </div>
      )}

      {matchedUsers.length > 0 && (
        <div className="border-b border-hive-border/70 p-2">
          <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-hive-muted">
            People
          </div>
          {matchedUsers.map((person) => (
            <Link
              key={person._id}
              to={`/u/${person.username}`}
              onClick={() => {
                setSearchFocused(false);
                setMobileSearchOpen(false);
              }}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition hover:bg-hive-nectarSoft"
            >
              <HexAvatar
                name={person.displayName || person.username}
                src={person.avatarUrl}
                size="xs"
              />
              <span className="truncate font-bold text-hive-ink">u/{person.username}</span>
              {person.displayName && (
                <span className="truncate text-xs text-hive-muted">{person.displayName}</span>
              )}
            </Link>
          ))}
        </div>
      )}

      {matchedPosts.length > 0 && (
        <div className="border-b border-hive-border/70 p-2">
          <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-hive-muted">
            Posts
          </div>
          {matchedPosts.map((post) => (
            <Link
              key={post._id}
              to={`/post/${post._id}`}
              onClick={() => {
                setSearchFocused(false);
                setMobileSearchOpen(false);
              }}
              className="block rounded-xl px-2.5 py-2 text-sm transition hover:bg-hive-nectarSoft"
            >
              <p className="truncate font-semibold text-hive-ink">{post.title}</p>
              <p className="text-xs text-hive-muted">
                h/{post.community?.name} · {formatCompact(post.score)} nectar
              </p>
            </Link>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={handleSearchSubmit}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-bold text-hive-honey transition hover:bg-hive-nectarSoft"
      >
        <SearchIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">Search all HivePost results for &ldquo;{query.trim()}&rdquo;</span>
      </button>
    </div>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-hive-border bg-hive-surface/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-1.5 px-2.5 sm:gap-3 sm:px-5">
        {/* Left: Mobile menu + Brand */}
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-hive-secondary transition active:scale-95 hover:bg-hive-recessed hover:text-hive-ink sm:h-9 sm:w-9 lg:hidden"
          >
            <MenuIcon className="h-5 w-5" />
          </button>

          <Link
            to="/"
            className="flex items-center gap-1.5 rounded-xl pr-0.5 transition active:scale-[0.98] hover:opacity-90 sm:gap-2 sm:pr-1"
          >
            <HiveLogoMark className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
            <span className="text-[17px] font-extrabold tracking-tight text-hive-ink sm:text-[19px]">
              Hive<span className="text-hive-honey">Post</span>
            </span>
          </Link>
        </div>

        {/* Center: Live Search Bar (Desktop / Tablet) */}
        <div ref={searchBoxRef} className="relative mx-2 hidden max-w-xl flex-1 sm:block">
          <form onSubmit={handleSearchSubmit} role="search">
            <label htmlFor="hivepost-global-search" className="sr-only">
              Search HivePost
            </label>
            <div className="relative flex items-center">
              <SearchIcon className="pointer-events-none absolute left-3.5 h-4 w-4 text-hive-muted" />
              <input
                ref={searchInputRef}
                id="hivepost-global-search"
                type="search"
                enterKeyHint="search"
                value={query}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search hives, posts, and people…"
                className="h-10 w-full rounded-full border border-hive-border bg-hive-recessed py-2 pl-10 pr-16 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:bg-hive-elevated focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 flex h-6 w-6 items-center justify-center rounded-full text-hive-muted hover:bg-hive-border/60 hover:text-hive-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-3 hidden rounded-md border border-hive-border bg-hive-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-hive-muted md:inline-block">
                  /
                </kbd>
              )}
            </div>
          </form>
          {searchFocused && !trimmed && isAuthenticated && (
            <SearchHistory key={activeUser?._id} onSelect={handleSelectHistory} />
          )}

          {searchDropdownContent && (
            <div className="absolute left-0 right-0 top-12 z-50">{searchDropdownContent}</div>
          )}
        </div>

        {/* Right: Mobile Search toggle, Create, Chat, Notifications, Account / Guest Auth */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen((open) => !open);
              setNotifOpen(false);
              setAccountOpen(false);
            }}
            aria-label={mobileSearchOpen ? 'Close search' : 'Open search'}
            aria-expanded={mobileSearchOpen}
            className={`flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-95 sm:hidden ${
              mobileSearchOpen
                ? 'border-hive-honey bg-hive-nectar text-hive-honey'
                : 'border-transparent text-hive-secondary hover:border-hive-border hover:bg-hive-recessed hover:text-hive-ink'
            }`}
          >
            {mobileSearchOpen ? (
              <CloseIcon className="h-[18px] w-[18px]" />
            ) : (
              <SearchIcon className="h-[18px] w-[18px]" />
            )}
          </button>

          {isAuthenticated && activeUser ? (
            <>
              <Link
                to="/submit"
                aria-label="New Post"
                className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full bg-hive-honey text-xs font-bold text-[#FFFDF8] shadow-sm transition active:scale-95 hover:bg-hive-honeyHover dark:text-[#1F170E] sm:h-9 sm:w-auto sm:px-3.5"
              >
                <PlusIcon className="h-4 w-4" />
                <span className="hidden sm:inline">New Post</span>
              </Link>

              {chatEnabled && (
                <Link
                  to="/chat"
                  aria-label={chatBadge > 0 ? `Chat, ${chatBadge} unread` : 'Chat'}
                  className="relative flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-hive-secondary transition active:scale-95 hover:border-hive-border hover:bg-hive-recessed hover:text-hive-ink sm:h-9 sm:w-9"
                >
                  <ChatIcon className="h-[18px] w-[18px]" />
                  {chatBadge > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-hive-honey px-1 text-[10px] font-extrabold text-[#FFFDF8] dark:text-[#1F170E] sm:right-1 sm:top-1">
                      {chatBadge > 99 ? '99+' : chatBadge}
                    </span>
                  )}
                </Link>
              )}

              {/* Notifications Popover */}
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((open) => !open);
                    setAccountOpen(false);
                    setMobileSearchOpen(false);
                  }}
                  aria-label="Notifications"
                  aria-expanded={notifOpen}
                  className="relative flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-hive-secondary transition active:scale-95 hover:border-hive-border hover:bg-hive-recessed hover:text-hive-ink sm:h-9 sm:w-9"
                >
                  <BellIcon className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-hive-honey px-1 text-[10px] font-extrabold text-[#FFFDF8] dark:text-[#1F170E] sm:right-1 sm:top-1">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed left-3 right-3 top-[calc(3.75rem+env(safe-area-inset-top,0px))] z-50 overflow-hidden rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-80">
                    <div className="flex items-center justify-between border-b border-hive-border px-4 py-3">
                      <span className="text-sm font-bold text-hive-ink">Buzz & Activity</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="text-xs font-bold text-hive-honey hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-hive-muted">
                        <p className="font-semibold text-hive-secondary">No notifications yet</p>
                        <p className="mt-1">Replies and activity will appear here.</p>
                      </div>
                    ) : (
                      <div className="max-h-[65dvh] divide-y divide-hive-border/60 overflow-y-auto overscroll-contain sm:max-h-80">
                        {notifications.map((item) => (
                          <Link
                            key={item._id}
                            to={notificationLink(item)}
                            onClick={() => {
                              if (!item.read) markNotificationRead(item._id);
                              setNotifOpen(false);
                            }}
                            className={`flex items-start gap-3 px-4 py-3 text-xs transition hover:bg-hive-nectarSoft ${
                              item.read ? 'opacity-80' : 'bg-hive-nectarSoft/60'
                            }`}
                          >
                            {item.actor ? (
                              <HexAvatar
                                name={item.actor.displayName || item.actor.username}
                                src={item.actor.avatarUrl}
                                size="xs"
                                className="mt-0.5"
                              />
                            ) : (
                              <TrophyIcon className="mt-0.5 h-6 w-6 shrink-0 text-hive-honey" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="leading-snug text-hive-ink">
                                {item.actor && (
                                  <span className="font-bold">u/{item.actor.username} </span>
                                )}
                                {notificationText(item)}
                              </p>
                              <p className="mt-1 text-[11px] text-hive-muted">
                                {formatTimeAgo(item.createdAt)}
                              </p>
                            </div>
                            {!item.read && (
                              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-hive-honey" />
                            )}
                          </Link>
                        ))}
                        {hasOlderNotifications && (
                          <button
                            type="button"
                            onClick={loadOlderNotifications}
                            disabled={loadingOlderNotifications}
                            className="w-full px-4 py-3 text-xs font-bold text-hive-honey hover:bg-hive-nectarSoft disabled:opacity-50"
                          >
                            {loadingOlderNotifications ? 'Loading…' : 'Show older'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Account Menu */}
              <div ref={accountRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen((open) => !open);
                    setNotifOpen(false);
                    setMobileSearchOpen(false);
                  }}
                  aria-label="Account menu"
                  aria-expanded={accountOpen}
                  className="flex h-8 items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface p-1 transition active:scale-95 hover:border-hive-borderStrong hover:bg-hive-recessed/60 sm:h-9 sm:gap-2 sm:pl-1.5 sm:pr-2.5"
                >
                  <HexAvatar
                    name={activeUser.displayName || activeUser.username}
                    src={activeUser.avatarUrl}
                    size="xs"
                  />
                  <div className="hidden text-left leading-tight md:block">
                    <div className="max-w-[100px] truncate text-xs font-bold text-hive-ink">
                      {activeUser.displayName || activeUser.username}
                    </div>
                    <div className="tabular-nums text-[10px] font-semibold text-hive-honey">
                      {formatCompact(totalNectar)} nectar
                    </div>
                  </div>
                  <ChevronDownIcon className="hidden h-3.5 w-3.5 text-hive-muted sm:block" />
                </button>

                {accountOpen && (
                  <div className="absolute right-0 top-11 z-50 w-64 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop">
                    <div className="border-b border-hive-border bg-hive-nectarSoft/60 px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <HexAvatar
                          name={activeUser.displayName || activeUser.username}
                          src={activeUser.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-hive-ink">
                            {activeUser.displayName || activeUser.username}
                          </p>
                          <p className="truncate text-xs text-hive-muted">
                            u/{activeUser.username}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-1.5 text-sm">
                      <Link
                        to={`/u/${activeUser.username}`}
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-medium text-hive-ink transition hover:bg-hive-recessed"
                      >
                        <UserIcon className="h-4 w-4 text-hive-muted" />
                        <span>My Profile</span>
                      </Link>
                      <Link
                        to="/saved"
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-medium text-hive-ink transition hover:bg-hive-recessed"
                      >
                        <BookmarkIcon className="h-4 w-4 text-hive-muted" />
                        <span>Saved Posts</span>
                      </Link>
                      <Link
                        to="/settings"
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-medium text-hive-ink transition hover:bg-hive-recessed"
                      >
                        <SettingsIcon className="h-4 w-4 text-hive-muted" />
                        <span>Settings & Account</span>
                      </Link>
                      {onOpenFeedback && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onOpenFeedback();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-hive-ink transition hover:bg-hive-recessed"
                        >
                          <FeedbackIcon className="h-4 w-4 text-hive-muted" />
                          <span>Send Feedback</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={toggleTheme}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 font-medium text-hive-ink transition hover:bg-hive-recessed"
                      >
                        <span className="flex items-center gap-2.5">
                          {prefs.theme === 'dark' ? (
                            <SunIcon className="h-4 w-4 text-hive-gold" />
                          ) : (
                            <MoonIcon className="h-4 w-4 text-hive-muted" />
                          )}
                          <span>
                            {prefs.theme === 'dark' ? 'Golden Light Mode' : 'Midnight Hive Dark'}
                          </span>
                        </span>
                      </button>
                    </div>

                    <div className="border-t border-hive-border p-1.5 text-sm">
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <LogOutIcon className="h-4 w-4" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={prefs.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="hidden h-9 w-9 items-center justify-center rounded-full border border-hive-border text-hive-secondary transition active:scale-95 hover:bg-hive-recessed hover:text-hive-ink sm:flex"
              >
                {prefs.theme === 'dark' ? (
                  <SunIcon className="h-4 w-4 text-hive-gold" />
                ) : (
                  <MoonIcon className="h-4 w-4" />
                )}
              </button>
              <Link
                to="/login"
                className="inline-flex h-8 items-center whitespace-nowrap rounded-full border border-hive-border px-2.5 text-xs font-bold text-hive-ink transition active:scale-95 hover:bg-hive-recessed sm:h-9 sm:px-3.5"
              >
                Sign In
              </Link>
              <Link
                to="/signup"
                className="inline-flex h-8 items-center whitespace-nowrap rounded-full bg-hive-honey px-2.5 text-xs font-bold text-[#FFFDF8] shadow-sm transition active:scale-95 hover:bg-hive-honeyHover dark:text-[#1F170E] sm:h-9 sm:px-3.5"
              >
                Join
                <span className="hidden sm:inline">&nbsp;Hive</span>
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Expandable Mobile Search Row (< sm) */}
      {mobileSearchOpen && (
        <div
          ref={mobileSearchBoxRef}
          className="relative border-t border-hive-border bg-hive-surface px-3 py-2.5 sm:hidden"
        >
          <div className="relative">
            <form onSubmit={handleSearchSubmit} role="search" className="relative flex items-center">
              <label htmlFor="hivepost-mobile-search" className="sr-only">
                Search HivePost
              </label>
              <SearchIcon className="pointer-events-none absolute left-3.5 h-4 w-4 text-hive-muted" />
              <input
                ref={mobileSearchInputRef}
                id="hivepost-mobile-search"
                type="search"
                enterKeyHint="search"
                value={query}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search hives, posts, and people…"
                className="h-10 w-full rounded-full border border-hive-border bg-hive-recessed/70 pl-10 pr-10 text-sm text-hive-ink placeholder:text-hive-muted transition focus:border-hive-honey focus:bg-hive-elevated focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    mobileSearchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full text-hive-muted hover:bg-hive-border/60 hover:text-hive-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {searchFocused && !trimmed && isAuthenticated && (
              <SearchHistory key={activeUser?._id} onSelect={handleSelectHistory} />
            )}
          </div>

          {searchDropdownContent && (
            <div className="absolute left-3 right-3 top-full z-50 mt-1.5">
              {searchDropdownContent}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
