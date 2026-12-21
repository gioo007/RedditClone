import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attachTokenRefresh, buildSocketAuth, socketUrlFrom } from '../src/api/chatSocket.js';

describe('buildSocketAuth', () => {
  it('reads the token at call time, so reconnects use the newest token', () => {
    let token = 'a';
    const auth = buildSocketAuth(() => token);
    let first;
    auth((value) => (first = value));
    token = 'b';
    let second;
    auth((value) => (second = value));
    assert.deepEqual(first, { token: 'a' });
    assert.deepEqual(second, { token: 'b' });
  });
});

describe('socketUrlFrom', () => {
  it('uses the page origin for a relative API URL', () => {
    assert.equal(socketUrlFrom('/api', 'http://localhost:5173'), 'http://localhost:5173');
  });

  it('uses the API origin for an absolute API URL', () => {
    assert.equal(
      socketUrlFrom('https://api.example.com/api', 'https://x.app'),
      'https://api.example.com'
    );
  });
});

function fakeSocket() {
  const handlers = new Map();
  return {
    connected: false,
    active: false,
    connects: 0,
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
    },
    async fire(event, arg) {
      for (const fn of handlers.get(event) || []) await fn(arg);
    },
    connect() {
      this.connects += 1;
    },
  };
}

const unauthorized = new Error('unauthorized');

describe('attachTokenRefresh', () => {
  it('refreshes the token and reconnects when the handshake is refused', async () => {
    const socket = fakeSocket();
    let refreshes = 0;
    attachTokenRefresh(socket, { refresh: async () => (refreshes += 1) });
    await socket.fire('connect_error', unauthorized);
    assert.equal(refreshes, 1);
    assert.equal(socket.connects, 1);
  });

  it('ignores other connection errors', async () => {
    const socket = fakeSocket();
    let refreshes = 0;
    attachTokenRefresh(socket, { refresh: async () => (refreshes += 1) });
    await socket.fire('connect_error', new Error('xhr poll error'));
    assert.equal(refreshes, 0);
  });

  it('stops after maxAttempts refusals in a row, and a connect resets the count', async () => {
    const socket = fakeSocket();
    let refreshes = 0;
    attachTokenRefresh(socket, { refresh: async () => (refreshes += 1), maxAttempts: 2 });
    for (let i = 0; i < 4; i += 1) await socket.fire('connect_error', unauthorized);
    assert.equal(refreshes, 2);
    await socket.fire('connect');
    await socket.fire('connect_error', unauthorized);
    assert.equal(refreshes, 3);
  });

  it('a failed refresh does not throw or reconnect', async () => {
    const socket = fakeSocket();
    attachTokenRefresh(socket, {
      refresh: async () => {
        throw new Error('offline');
      },
    });
    await socket.fire('connect_error', unauthorized);
    assert.equal(socket.connects, 0);
  });

  it('retry() reconnects a stopped socket with a fresh count', async () => {
    const socket = fakeSocket();
    let refreshes = 0;
    const { retry } = attachTokenRefresh(socket, {
      refresh: async () => (refreshes += 1),
      maxAttempts: 1,
    });
    await socket.fire('connect_error', unauthorized);
    await socket.fire('connect_error', unauthorized);
    assert.equal(refreshes, 1);
    const before = socket.connects;
    retry();
    assert.equal(socket.connects, before + 1);
    await socket.fire('connect_error', unauthorized);
    assert.equal(refreshes, 2);
  });

  it('retry() leaves a connected or reconnecting socket alone', () => {
    const socket = fakeSocket();
    const { retry } = attachTokenRefresh(socket, { refresh: async () => {} });
    socket.connected = true;
    retry();
    socket.connected = false;
    socket.active = true;
    retry();
    assert.equal(socket.connects, 0);
  });

  it('dispose() prevents reconnect if refresh resolves after unmount/logout (H14)', async () => {
    const socket = fakeSocket();
    let resolveRefresh;
    const { dispose } = attachTokenRefresh(socket, {
      refresh: () => new Promise((resolve) => (resolveRefresh = resolve)),
    });
    const pending = socket.fire('connect_error', unauthorized);
    dispose();
    resolveRefresh();
    await pending;
    assert.equal(socket.connects, 0);
  });
});
