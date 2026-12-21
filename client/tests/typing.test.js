import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTypingNotifier } from '../src/utils/typing.js';

function harness({ resendMs = 2500, idleMs = 3000 } = {}) {
  const sent = [];
  const timers = new Map();
  let nextId = 0;
  let time = 0;
  const notifier = createTypingNotifier({
    send: (typing) => sent.push(typing),
    resendMs,
    idleMs,
    now: () => time,
    setTimer: (fn) => {
      nextId += 1;
      timers.set(nextId, fn);
      return nextId;
    },
    clearTimer: (id) => timers.delete(id),
  });
  return {
    notifier,
    sent,
    advance(ms) {
      time += ms;
    },
    fireTimers() {
      for (const [id, fn] of [...timers]) {
        timers.delete(id);
        fn();
      }
    },
    pendingTimers: () => timers.size,
  };
}

describe('createTypingNotifier', () => {
  it('sends "typing" once for a burst of keystrokes', () => {
    const h = harness();
    h.notifier.typed();
    h.advance(500);
    h.notifier.typed();
    h.notifier.typed();
    assert.deepEqual(h.sent, [true]);
  });

  it('repeats "typing" after resendMs, so the other side does not time out', () => {
    const h = harness();
    h.notifier.typed();
    h.advance(2500);
    h.notifier.typed();
    assert.deepEqual(h.sent, [true, true]);
  });

  it('sends "stopped" after idleMs without a keystroke', () => {
    const h = harness();
    h.notifier.typed();
    h.fireTimers();
    assert.deepEqual(h.sent, [true, false]);
  });

  it('stop() sends "stopped" once, only if typing, and cancels the idle timer', () => {
    const h = harness();
    h.notifier.stop();
    assert.deepEqual(h.sent, []);
    h.notifier.typed();
    h.notifier.stop();
    h.notifier.stop();
    assert.deepEqual(h.sent, [true, false]);
    assert.equal(h.pendingTimers(), 0);
  });

  it('typing again after a stop sends "typing" right away', () => {
    const h = harness();
    h.notifier.typed();
    h.notifier.stop();
    h.notifier.typed();
    assert.deepEqual(h.sent, [true, false, true]);
  });
});
