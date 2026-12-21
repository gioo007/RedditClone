import { io } from 'socket.io-client';

/**
 * The server origin the socket connects to: the page's own origin when the API URL is
 * relative (dev proxy / Nginx), otherwise the API's origin.
 */
export function socketUrlFrom(apiBaseUrl, pageOrigin) {
  return new URL(apiBaseUrl, pageOrigin).origin;
}

/**
 * Socket.IO calls this on every (re)connect, so each attempt sends the current access
 * token instead of the one from login (access tokens expire after 15 minutes).
 */
export function buildSocketAuth(getToken) {
  return (callback) => callback({ token: getToken() });
}

/**
 * The handshake checks the access token. When the server refuses it ("unauthorized"),
 * refresh the token and connect again, up to `maxAttempts` times in a row; a successful
 * connect resets the count. Socket.IO does not retry a refused handshake by itself, so
 * `retry()` is there for a later moment (e.g. a new token from another request) to bring
 * a stopped socket back.
 */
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
      // Offline or session over: AuthContext handles a logout; retry() covers the rest.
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
