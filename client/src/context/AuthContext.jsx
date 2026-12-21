import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { configureAuthHandlers } from '../api/httpClient.js';
import api, { setAccessToken } from '../api/index.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [sessionExpiredCount, setSessionExpiredCount] = useState(0);
  const authRequestId = useRef(0);

  useEffect(() => {
    configureAuthHandlers({
      onRefreshSuccess: (data) => {
        if (!data?.token) return;
        setToken(data.token);
        if (data.user) {
          setUser(data.user);
        }
        setAuthError(null);
      },
      onRefreshFailure: () => {
        setToken(null);
        setUser(null);
        setSessionExpiredCount((count) => count + 1);
      },
    });

    return () => {
      configureAuthHandlers({ onRefreshSuccess: null, onRefreshFailure: null });
    };
  }, []);

  useEffect(() => {
    let active = true;
    const requestId = ++authRequestId.current;
    api.auth
      .refresh()
      .then((res) => {
        if (!active || requestId !== authRequestId.current) return;
        setAccessToken(res.data.token);
        setToken(res.data.token);
        setUser(res.data.user);
        setAuthError(null);
      })
      .catch((err) => {
        if (!active || requestId !== authRequestId.current) return;
        if (err?.statusCode !== 401) {
          setAuthError(err);
        }
        setAccessToken(null);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active && requestId === authRequestId.current) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    authRequestId.current += 1;
    setIsLoading(false);
    const res = await api.auth.login(credentials);
    setAccessToken(res.data.token);
    setToken(res.data.token);
    setUser(res.data.user);
    setAuthError(null);
    return res.data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const res = await api.auth.register(payload);
    if (res?.data?.verificationRequired) {
      return res.data;
    }
    authRequestId.current += 1;
    setIsLoading(false);
    setAccessToken(res.data.token);
    setToken(res.data.token);
    setUser(res.data.user);
    setAuthError(null);
    return res.data.user;
  }, []);

  const verifyRegister = useCallback(async ({ email, code }) => {
    authRequestId.current += 1;
    setIsLoading(false);
    const res = await api.auth.verifyRegister(email, code);
    setAccessToken(res.data.token);
    setToken(res.data.token);
    setUser(res.data.user);
    setAuthError(null);
    return res.data.user;
  }, []);

  const applySession = useCallback((data) => {
    if (!data?.token) return;
    authRequestId.current += 1;
    setIsLoading(false);
    setAccessToken(data.token);
    setToken(data.token);
    if (data.user) {
      setUser(data.user);
    }
    setAuthError(null);
  }, []);

  const googleLogin = useCallback(
    async (credential) => {
      const res = await api.auth.googleLogin(credential);
      if (res?.data?.needsUsername) {
        return res.data;
      }
      applySession(res.data);
      return res.data.user;
    },
    [applySession]
  );

  const completeGoogleSignup = useCallback(
    async ({ pendingToken, username }) => {
      const res = await api.auth.completeGoogleSignup({ pendingToken, username });
      applySession(res.data);
      return res.data.user;
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    authRequestId.current += 1;
    setIsLoading(false);
    try {
      await api.auth.logout();
    } catch {
      // Clear local session regardless of server status
    }
    setAccessToken(null);
    setToken(null);
    setUser(null);
    setAuthError(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      isLoading,
      authError,
      sessionExpiredCount,
      isAuthenticated: Boolean(token),
      setUser,
      applySession,
      login,
      googleLogin,
      completeGoogleSignup,
      register,
      verifyRegister,
      logout,
    }),
    [
      user,
      token,
      isLoading,
      authError,
      sessionExpiredCount,
      applySession,
      login,
      googleLogin,
      completeGoogleSignup,
      register,
      verifyRegister,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
