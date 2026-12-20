import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'hivepost_preferences_v1';

const VALID_SORTS = new Set(['new', 'top']);

const DEFAULT_PREFS = {
  theme: 'light', // 'light' | 'dark'
  density: 'comfortable', // 'comfortable' | 'compact'
  defaultSort: 'new', // 'new' | 'top'
  showAiSummaries: true,
  notifications: {
    replies: true,
    upvotes: true,
    mentions: true,
    hiveDigest: false,
  },
  privacy: {
    showOnlineStatus: true,
    allowProfileDiscovery: true,
    showNectarOnProfile: true,
  },
};

function readInitialPrefs() {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    const normalizedSort = VALID_SORTS.has(parsed.defaultSort)
      ? parsed.defaultSort
      : DEFAULT_PREFS.defaultSort;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      defaultSort: normalizedSort,
      notifications: { ...DEFAULT_PREFS.notifications, ...(parsed.notifications || {}) },
      privacy: { ...DEFAULT_PREFS.privacy, ...(parsed.privacy || {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const PreferencesContext = createContext(null);

export function PreferencesProvider({ children }) {
  const [prefs, setPrefs] = useState(readInitialPrefs);

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, [prefs]);

  const updatePrefs = useCallback((patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (!VALID_SORTS.has(next.defaultSort)) {
        next.defaultSort = DEFAULT_PREFS.defaultSort;
      }
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setPrefs((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const updateNotificationPref = useCallback((key, value) => {
    setPrefs((prev) => ({
      ...prev,
      notifications: { ...prev.notifications, [key]: value },
    }));
  }, []);

  const updatePrivacyPref = useCallback((key, value) => {
    setPrefs((prev) => ({
      ...prev,
      privacy: { ...prev.privacy, [key]: value },
    }));
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefs(DEFAULT_PREFS);
  }, []);

  const value = useMemo(
    () => ({
      prefs,
      updatePrefs,
      toggleTheme,
      updateNotificationPref,
      updatePrivacyPref,
      resetPrefs,
    }),
    [prefs, updatePrefs, toggleTheme, updateNotificationPref, updatePrivacyPref, resetPrefs]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used within PreferencesProvider');
  return ctx;
}
