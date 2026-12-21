import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'hivepost_preferences_v1';

const VALID_SORTS = new Set(['best', 'new', 'top']);

const DEFAULT_PREFS = {
  theme: 'light', // 'light' | 'dark'
  density: 'comfortable', // 'comfortable' | 'compact'
  defaultSort: 'best', // 'best' | 'new' | 'top'
  defaultSortCustomized: false,
  showAiSummaries: true,
  sounds: { notifications: true, chat: true },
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
    const hasExplicitSort = Boolean(parsed.defaultSortCustomized);
    const rawSort = !hasExplicitSort && parsed.defaultSort === 'new' ? 'best' : parsed.defaultSort;
    const normalizedSort = VALID_SORTS.has(rawSort) ? rawSort : DEFAULT_PREFS.defaultSort;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      defaultSort: normalizedSort,
      defaultSortCustomized: hasExplicitSort,
      sounds: { ...DEFAULT_PREFS.sounds, ...(parsed.sounds || {}) },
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
    const isDark = prefs.theme === 'dark';
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const themeColor = isDark ? '#1d1812' : '#fffdf8';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, [prefs]);

  const updatePrefs = useCallback((patch) => {
    setPrefs((prev) => {
      const next = {
        ...prev,
        ...patch,
        ...(patch.defaultSort !== undefined && patch.defaultSortCustomized === undefined
          ? { defaultSortCustomized: true }
          : {}),
      };
      if (!VALID_SORTS.has(next.defaultSort)) {
        next.defaultSort = DEFAULT_PREFS.defaultSort;
      }
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setPrefs((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const updateSoundPref = useCallback((key, value) => {
    setPrefs((prev) => ({ ...prev, sounds: { ...prev.sounds, [key]: value } }));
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
      updateSoundPref,
      updatePrivacyPref,
      resetPrefs,
    }),
    [prefs, updatePrefs, toggleTheme, updateSoundPref, updatePrivacyPref, resetPrefs]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used within PreferencesProvider');
  return ctx;
}
