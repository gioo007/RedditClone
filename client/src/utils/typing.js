/**
 * Turns keystrokes into a few "typing" / "stopped" signals for the other person.
 * - The first keystroke sends "typing"; more keystrokes repeat it at most every `resendMs`,
 *   so the other side (which hides the indicator after a few seconds of silence) keeps it.
 * - `idleMs` without a keystroke, or `stop()` (message sent, box cleared, chat closed),
 *   sends "stopped" once.
 */
export function createTypingNotifier({
  send,
  resendMs = 2500,
  idleMs = 3000,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let typing = false;
  let lastSentAt = 0;
  let idleTimer = null;

  function stop() {
    if (idleTimer !== null) {
      clearTimer(idleTimer);
      idleTimer = null;
    }
    if (!typing) return;
    typing = false;
    send(false);
  }

  function typed() {
    const at = now();
    if (!typing || at - lastSentAt >= resendMs) {
      typing = true;
      lastSentAt = at;
      send(true);
    }
    if (idleTimer !== null) clearTimer(idleTimer);
    idleTimer = setTimer(() => {
      idleTimer = null;
      stop();
    }, idleMs);
  }

  return { typed, stop };
}
