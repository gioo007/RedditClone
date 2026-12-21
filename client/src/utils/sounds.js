const VOLUME = 0.12;
const MIN_GAP_MS = 800;

export const SOUNDS = {
  chat: [
    { frequency: 620, at: 0, length: 0.12 },
    { frequency: 930, at: 0.09, length: 0.18 },
  ],
  notification: [
    { frequency: 1047, at: 0, length: 0.35 },
    { frequency: 1319, at: 0.13, length: 0.35 },
    { frequency: 1568, at: 0.26, length: 0.6 },
  ],
};

export function createSoundPlayer({
  createContext = () => new window.AudioContext(),
  now = Date.now,
} = {}) {
  let context = null;
  const lastPlayed = new Map();

  function unlock() {
    try {
      context ||= createContext();
      if (context.state !== 'running') context.resume().catch(() => {});
    } catch {
      context = null;
    }
  }

  function canPlay() {
    return context?.state === 'running';
  }

  function play(kind) {
    if (!canPlay()) return false;
    const at = now();
    if (at - (lastPlayed.get(kind) ?? -Infinity) < MIN_GAP_MS) return false;
    lastPlayed.set(kind, at);
    for (const note of SOUNDS[kind]) {
      const start = context.currentTime + note.at;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(VOLUME, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + note.length);
    }
    return true;
  }

  return { unlock, canPlay, play };
}

export function isReadingChat(conversationId, { pathname, focused }) {
  return focused && pathname === `/chat/${conversationId}`;
}

export const soundPlayer = createSoundPlayer();
