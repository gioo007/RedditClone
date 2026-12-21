import { io } from 'socket.io-client';

export function socketUrlFrom(apiBaseUrl, pageOrigin) {
  return new URL(apiBaseUrl, pageOrigin).origin;
}

export function buildSocketAuth(getToken) {
  return (callback) => callback({ token: getToken() });
}

export function attachTokenRefresh(socket, { refresh, maxAttempts = 3 }) {
  let attempts = 0;
  let disposed = false;

  socket.on('connect', () => {
    attempts = 0;
  });
  socket.on('connect_error', async (err) => {
    if (disposed || err?.message !== 'unauthorized' || attempts >= maxAttempts) return;
    attempts += 1;
    try {
      await refresh();
      if (disposed) return;
      socket.connect();
    } catch {
      return;
    }
  });

  return {
    retry() {
      if (disposed || socket.connected || socket.active) return;
      attempts = 0;
      socket.connect();
    },
    dispose() {
      disposed = true;
    },
  };
}

export function createChatSocket({ getToken, url }) {
  return io(url, {
    autoConnect: false,
    auth: buildSocketAuth(getToken),
    withCredentials: true,
  });
}
