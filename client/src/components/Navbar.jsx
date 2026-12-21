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

export default function Navbar({ onOpenMobileMenu }) {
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
  const [liveResults, setLiveResults] = useState({ communities: [], users: [], posts: [] });
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const searchInputRef = useRef(null);
  const searchBoxRef = useRef(null);
  const notifRef = useRef(null);
  const accountRef = useRef(null);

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
        setNotifOpen(false);
        setAccountOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(event) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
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
  navigate(`/search?q=${encodeURIComponent(cleaned)}`);
}

  async function handleLogout() {
    setAccountOpen(false);
    await logout();
    pushToast('Signed out of HivePost');
    navigate('/');
  }

  const totalNectar = (activeUser?.karma?.post || 0) + (activeUser?.karma?.comment || 0);

  return (
    <header className="sticky top-0 z-40 border-b border-hive-border bg-hive-surface/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-3 px-3 sm:px-5">
        {/* Left: Mobile menu + Brand */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink lg:hidden"
          >
            <MenuIcon className="h-5 w-5" />
          </button>

          <Link
            to="/"
            className="flex items-center gap-2 rounded-xl pr-1 transition hover:opacity-90"
          >
            <HiveLogoMark className="h-8 w-8 shrink-0" />
            <span className="text-[19px] font-extrabold tracking-tight text-hive-ink">
              Hive<span className="text-hive-honey">Post</span>
            </span>
          </Link>
        </div>

        {/* Center: Live Search Bar */}
        <div ref={searchBoxRef} className="relative mx-2 max-w-xl flex-1">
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
                <kbd className="pointer-events-none absolute right-3 hidden rounded-md border border-hive-border bg-hive-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-hive-muted sm:inline-block">
                  /
                </kbd>
              )}
            </div>
          </form>
          {searchFocused && !trimmed && isAuthenticated && (
  <SearchHistory
    key={activeUser?._id}
    onSelect={(selectedQuery) => {
      setQuery(selectedQuery);
      setSearchFocused(false);

      searchHistoryApi.save(selectedQuery).catch(() => {
        console.error('Could not update search history');
      });

      navigate(`/search?q=${encodeURIComponent(selectedQuery)}`);
    }}
  />
)}

          {searchFocused && trimmed && (
            <div className="absolute left-0 right-0 top-12 z-50 overflow-hidden rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop">
              {matchedHives.length > 0 && (
                <div className="border-b border-hive-border/70 p-2">
                  <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-hive-muted">
                    Hives
                  </div>
                  {matchedHives.map((hive) => (
                    <Link
                      key={hive._id}
                      to={`/h/${hive.name}`}
                      onClick={() => setSearchFocused(false)}
                      className="flex items-center justify-between rounded-xl px-2.5 py-2 text-sm transition hover:bg-hive-nectarSoft"
                    >
                      <span className="flex items-center gap-2.5">
                        <HexAvatar name={hive.name} src={hive.iconUrl} size="xs" />
                        <span className="font-bold text-hive-ink">h/{hive.name}</span>
                        <span className="text-xs text-hive-muted">{hive.title}</span>
                      </span>
                      <span className="tabular-nums text-xs text-hive-muted">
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
                      onClick={() => setSearchFocused(false)}
                      className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition hover:bg-hive-nectarSoft"
                    >
                      <HexAvatar
                        name={person.displayName || person.username}
                        src={person.avatarUrl}
                        size="xs"
                      />
                      <span className="font-bold text-hive-ink">u/{person.username}</span>
                      {person.displayName && (
                        <span className="truncate text-xs text-hive-muted">
                          {person.displayName}
                        </span>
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
                      onClick={() => setSearchFocused(false)}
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
                <SearchIcon className="h-3.5 w-3.5" />
                <span>Search all HivePost results for &ldquo;{query.trim()}&rdquo;</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Create, Notifications, Account / Guest Auth */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {isAuthenticated && activeUser ? (
            <>
              <Link
                to="/submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-hive-honey px-3.5 text-xs font-bold text-[#FFFDF8] shadow-sm transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                <PlusIcon className="h-4 w-4" />
                <span className="hidden sm:inline">New Post</span>
              </Link>

              {chatEnabled && (
                <Link
                  to="/chat"
                  aria-label={chatBadge > 0 ? `Chat, ${chatBadge} unread` : 'Chat'}
                  className="relative flex h-9 w-9 items-center justify-center rounded-full border border-transparent text-hive-secondary transition hover:border-hive-border hover:bg-hive-recessed hover:text-hive-ink"
                >
                  <ChatIcon className="h-[18px] w-[18px]" />
                  {chatBadge > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-hive-honey px-1 text-[10px] font-extrabold text-[#FFFDF8] dark:text-[#1F170E]">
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
                  }}
                  aria-label="Notifications"
                  aria-expanded={notifOpen}
                  className="relative flex h-9 w-9 items-center justify-center rounded-full border border-transparent text-hive-secondary transition hover:border-hive-border hover:bg-hive-recessed hover:text-hive-ink"
                >
                  <BellIcon className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-hive-honey px-1 text-[10px] font-extrabold text-[#FFFDF8] dark:text-[#1F170E]">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop">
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
                      <div className="max-h-80 divide-y divide-hive-border/60 overflow-y-auto">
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
                  }}
                  aria-label="Account menu"
                  aria-expanded={accountOpen}
                  className="flex h-9 items-center gap-2 rounded-full border border-hive-border bg-hive-surface pl-1.5 pr-2.5 transition hover:border-hive-borderStrong hover:bg-hive-recessed/60"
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
                  <ChevronDownIcon className="h-3.5 w-3.5 text-hive-muted" />
                </button>

                {accountOpen && (
                  <div className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-2xl border border-hive-border bg-hive-elevated shadow-hivePop">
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
                className="flex h-9 w-9 items-center justify-center rounded-full border border-hive-border text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink"
              >
                {prefs.theme === 'dark' ? (
                  <SunIcon className="h-4 w-4 text-hive-gold" />
                ) : (
                  <MoonIcon className="h-4 w-4" />
                )}
              </button>
              <Link
                to="/login"
                className="inline-flex h-9 items-center rounded-full border border-hive-border px-3.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
              >
                Sign In
              </Link>
              <Link
                to="/signup"
                className="inline-flex h-9 items-center rounded-full bg-hive-honey px-3.5 text-xs font-bold text-[#FFFDF8] shadow-sm transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
              >
                Join Hive
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
