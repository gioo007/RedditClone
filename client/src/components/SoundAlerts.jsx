import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useChat, useChatEvent } from '../context/ChatContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { isReadingChat, soundPlayer } from '../utils/sounds.js';

const OTHER_TABS_WAIT_MS = 150;
const CLAIM_MS = 2000;

function claimForThisTab(eventId, action) {
  if (!navigator.locks) {
    action();
    return;
  }
  navigator.locks
    .request(`hivepost-sound:${eventId}`, { ifAvailable: true }, (lock) => {
      if (!lock) return undefined;
      action();
      return new Promise((resolve) => setTimeout(resolve, CLAIM_MS));
    })
    .catch(() => {});
}

export default function SoundAlerts() {
  const { user } = useAuth();
  const { unread } = useChat();
  const { prefs } = usePreferences();
  const meId = user?._id ? String(user._id) : '';
  const requestsRef = useRef(null);

  useEffect(() => {
    const unlock = () => soundPlayer.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!meId) {
      requestsRef.current = null;
      return;
    }
    if (unread.requests > 0 || requestsRef.current !== null) {
      requestsRef.current = unread.requests;
    }
  }, [meId, unread.requests]);

  function alertOnce(kind, eventId) {
    setTimeout(() => {
      if (soundPlayer.canPlay()) claimForThisTab(eventId, () => soundPlayer.play(kind));
    }, OTHER_TABS_WAIT_MS);
  }

  useChatEvent('notification:new', (payload) => {
    if (prefs.sounds.notifications && payload?.notification) {
      alertOnce('notification', payload.notification._id);
    }
  });

  useChatEvent('chat:message', (payload) => {
    const message = payload?.message;
    if (!prefs.sounds.chat || !message || message.sender === meId) return;
    const screen = { pathname: window.location.pathname, focused: document.hasFocus() };
    if (isReadingChat(payload.conversationId, screen)) {
      claimForThisTab(message._id, () => {});
      return;
    }
    alertOnce('chat', message._id);
  });

  useChatEvent('chat:unread', (payload) => {
    if (!payload) return;
    const prev = requestsRef.current;
    requestsRef.current = payload.requests;
    if (prev !== null && payload.requests > prev && prefs.sounds.chat) {
      alertOnce('chat', `${meId}:request:${payload.requests}`);
    }
  });

  return null;
}
