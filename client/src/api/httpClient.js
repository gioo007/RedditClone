import { handleMockRequest } from './mockAdapter.js';

const envMeta = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};

export const API_BASE_URL = envMeta.VITE_API_URL || '/api';
export const USE_MOCKS = String(envMeta.VITE_USE_MOCKS || 'false').toLowerCase() === 'true';

let accessToken = null;
let tokenEpoch = 0;
let refreshInFlight = null;
let authHandlers = {
  onRefreshSuccess: null,
  onRefreshFailure: null,
};

if (typeof window !== 'undefined' && window.localStorage) {
  try {
    window.localStorage.removeItem('reddit_clone_token');
  } catch (err) {
    if (err?.name !== 'SecurityError') throw err;
  }
}

export function setAccessToken(token) {
  tokenEpoch += 1;
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export function configureAuthHandlers({ onRefreshSuccess = null, onRefreshFailure = null } = {}) {
  authHandlers = { onRefreshSuccess, onRefreshFailure };
}

export class ApiClientError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR', details = [] } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function buildSearchParams(params) {
  const sp = new URLSearchParams();
  if (params) {
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        sp.set(key, String(val));
      }
    });
  }
  return sp;
}

function buildUrl(path, params) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  const url = new URL(`${baseUrl}${cleanPath}`, origin);
  const sp = buildSearchParams(params);
  sp.forEach((val, key) => url.searchParams.set(key, val));
  return url.toString();
}

const NO_REFRESH_AUTH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/register/verify',
  '/auth/refresh',
  '/auth/logout',
  '/auth/google',
  '/auth/google/complete',
  '/auth/forgot-password',
  '/auth/forgot-password/verify',
  '/auth/forgot-password/reset',
]);

function isAuthEndpoint(path) {
  const cleanPath = (path.startsWith('/') ? path : `/${path}`).split('?')[0];
  return NO_REFRESH_AUTH_PATHS.has(cleanPath);
}

function toApiError(statusCode, payload) {
  const apiErr = payload?.error || {};
  return new ApiClientError(
    apiErr.message || payload?.message || `Request failed with status ${statusCode}`,
    {
      statusCode,
      code: apiErr.code || 'INTERNAL_ERROR',
      details: apiErr.details || [],
    }
  );
}

async function refreshAccessTokenSingleFlight() {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const startEpoch = tokenEpoch;

  refreshInFlight = (async () => {
    const response = await fetch(buildUrl('/auth/refresh'), {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'include',
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok || payload?.success === false || !payload?.data?.token) {
      if (tokenEpoch === startEpoch) {
        accessToken = null;
        tokenEpoch += 1;
        if (response.status === 401 || response.status === 403) {
          authHandlers.onRefreshFailure?.(toApiError(response.status, payload));
        }
      }
      throw toApiError(response.status, payload);
    }

    if (tokenEpoch === startEpoch) {
      accessToken = payload.data.token;
      tokenEpoch += 1;
      authHandlers.onRefreshSuccess?.(payload.data);
    }

    return payload.data.token;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export function refreshAccessToken() {
  return refreshAccessTokenSingleFlight();
}

export async function apiRequest(
  path,
  { method = 'GET', params, body, headers = {}, signal, _retried = false } = {}
) {
  if (USE_MOCKS) {
    if (signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }
    const qs = buildSearchParams(params).toString();
    return handleMockRequest(`${path}${qs ? `?${qs}` : ''}`, { method, body });
  }

  const url = buildUrl(path, params);
  const hadAuthToken = Boolean(accessToken);

  const requestHeaders = {
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...headers,
  };

  const response = await fetch(url, {
    method,
    headers: requestHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'include',
    signal,
  });

  const payload = await response.json().catch(() => null);

  if (response.status === 401 && !_retried && !isAuthEndpoint(path) && hadAuthToken) {
    try {
      await refreshAccessTokenSingleFlight();
    } catch {
      throw toApiError(response.status, payload);
    }
    return apiRequest(path, { method, params, body, headers, signal, _retried: true });
  }

  if (!response.ok || payload?.success === false) {
    throw toApiError(response.status, payload);
  }

  return payload;
}
