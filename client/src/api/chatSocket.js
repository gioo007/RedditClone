import { io } from 'socket.io-client';

export function socketUrlFrom(apiBaseUrl, pageOrigin) {
  return new URL(apiBaseUrl, pageOrigin).origin;
}

export function buildSocketAuth(getToken) {
  return (callback) => callback({ token: getToken() });
}

export function attachTokenRefresh(socket, { refresh, maxAttempts = 3 }) {
  let attempts = 0;

  socket.on('connect', () => {
    attempts = 0;
  });
  socket.on('connect_error', async (err) => {
    if (err?.message !== 'unauthorized' || attempts >= maxAttempts) return;
    attempts += 1;
    try {
      await refresh();
      socket.connect();
    } catch {
      return;
    }
  });

  return {
    retry() {
      if (socket.connected || socket.active) return;
      attempts = 0;
      socket.connect();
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
