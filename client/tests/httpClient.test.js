import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  ApiClientError,
  apiRequest,
  configureAuthHandlers,
  getAccessToken,
  setAccessToken,
} from '../src/api/httpClient.js';
import { socialService } from '../src/api/socialService.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('httpClient 401 single-flight refresh & live-mode errors', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAccessToken(null);
    configureAuthHandlers({ onRefreshSuccess: null, onRefreshFailure: null });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
    configureAuthHandlers({ onRefreshSuccess: null, onRefreshFailure: null });
  });

  it('deduplicates concurrent 401 refreshes into a single /auth/refresh call and retries all requests', async () => {
    setAccessToken('expired-jwt');

    let refreshCalls = 0;
    let successCallbackCalls = 0;
    let receivedPayload = null;

    configureAuthHandlers({
      onRefreshSuccess: (data) => {
        successCallbackCalls += 1;
        receivedPayload = data;
      },
    });

    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target.endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return jsonResponse({
          success: true,
          data: { token: 'fresh-jwt', user: { _id: 'u1', username: 'alice' } },
        });
      }

      if (options.headers?.Authorization === 'Bearer expired-jwt') {
        return jsonResponse(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'Token expired' } },
          401
        );
      }

      if (options.headers?.Authorization === 'Bearer fresh-jwt') {
        return jsonResponse({ success: true, data: { path: target } }, 200);
      }

      return jsonResponse(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'No auth' } },
        401
      );
    };

    const [r1, r2, r3] = await Promise.all([
      apiRequest('/feed'),
      apiRequest('/communities'),
      apiRequest('/posts/123'),
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(successCallbackCalls, 1);
    assert.equal(receivedPayload.token, 'fresh-jwt');
    assert.equal(getAccessToken(), 'fresh-jwt');
    assert.equal(r1.success, true);
    assert.equal(r2.success, true);
    assert.equal(r3.success, true);
  });

  it('never attempts refresh on /auth/* endpoints returning 401', async () => {
    setAccessToken('some-token');
    let refreshCalls = 0;

    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
      }
      return jsonResponse(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } },
        401
      );
    };

    await assert.rejects(
      () => apiRequest('/auth/login', { method: 'POST', body: { identifier: 'a', password: 'b' } }),
      (err) => err instanceof ApiClientError && err.statusCode === 401
    );
    assert.equal(refreshCalls, 0);
  });

  it('refreshes on 401 for authenticated /auth/change-password/* endpoints (H4)', async () => {
    setAccessToken('expired-jwt');
    let refreshCalls = 0;

    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target.endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
        return jsonResponse({
          success: true,
          data: { token: 'fresh-jwt', user: { _id: 'u1', username: 'alice' } },
        });
      }
      if (options.headers?.Authorization === 'Bearer expired-jwt') {
        return jsonResponse(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'Token expired' } },
          401
        );
      }
      return jsonResponse({ success: true, data: { sent: true } }, 200);
    };

    const res = await apiRequest('/auth/change-password/request', { method: 'POST' });
    assert.equal(refreshCalls, 1);
    assert.equal(res.data.sent, true);
  });

  it('clears token and notifies onRefreshFailure when refresh itself returns 401', async () => {
    setAccessToken('expired-jwt');
    let failureCalls = 0;

    configureAuthHandlers({
      onRefreshFailure: () => {
        failureCalls += 1;
      },
    });

    globalThis.fetch = async () =>
      jsonResponse({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401);

    await assert.rejects(
      () => apiRequest('/feed'),
      (err) => err instanceof ApiClientError && err.statusCode === 401
    );

    assert.equal(failureCalls, 1);
    assert.equal(getAccessToken(), null);
  });

  it('does not trigger refresh for unauthenticated guests receiving 401', async () => {
    setAccessToken(null);
    let refreshCalls = 0;

    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
      }
      return jsonResponse(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } },
        401
      );
    };

    await assert.rejects(
      () => apiRequest('/posts/abc/vote', { method: 'PUT', body: { value: 1 } }),
      (err) => err instanceof ApiClientError && err.statusCode === 401
    );
    assert.equal(refreshCalls, 0);
  });

  it('socialService surfaces real 404 and network errors instead of falling back to mock data', async () => {
    globalThis.fetch = async () =>
      jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);

    await assert.rejects(
      () => socialService.getFeed({ limit: 20, sort: 'new' }),
      (err) => err instanceof ApiClientError && err.statusCode === 404
    );

    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    await assert.rejects(() => socialService.getCommunities(), TypeError);
  });
});
