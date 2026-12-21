import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SOUNDS, createSoundPlayer, isReadingChat } from '../src/utils/sounds.js';

function fakeContext(state) {
  const notes = [];
  const context = {
    state,
    currentTime: 0,
    notes,
    resume: async () => {
      context.state = 'running';
    },
    createGain: () => ({
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect: (next) => next,
    }),
    createOscillator: () => {
      const frequency = { value: 0 };
      return {
        frequency,
        connect: (next) => next,
        start: () => notes.push(frequency.value),
        stop() {},
      };
    },
  };
  return context;
}

describe('sounds', () => {
  it('stays silent until the user has clicked or typed', () => {
    const context = fakeContext('suspended');
    const player = createSoundPlayer({ createContext: () => context });
    assert.equal(player.play('chat'), false);
    player.unlock();
    assert.equal(player.play('chat'), true);
    assert.deepEqual(
      context.notes,
      SOUNDS.chat.map((n) => n.frequency)
    );
  });

  it('does not repeat the same sound in a burst, but plays the other one', () => {
    let time = 1000;
    const context = fakeContext('running');
    const player = createSoundPlayer({ createContext: () => context, now: () => time });
    player.unlock();
    assert.equal(player.play('chat'), true);
    time += 100;
    assert.equal(player.play('chat'), false);
    assert.equal(player.play('notification'), true);
    time += 1000;
    assert.equal(player.play('chat'), true);
  });

  it('never breaks the app when the browser has no audio', () => {
    const player = createSoundPlayer({
      createContext: () => {
        throw new Error('no audio');
      },
    });
    player.unlock();
    assert.equal(player.play('chat'), false);
  });

  it('knows when the user is already reading that chat', () => {
    assert.equal(isReadingChat('a', { pathname: '/chat/a', focused: true }), true);
    assert.equal(isReadingChat('a', { pathname: '/chat/a', focused: false }), false);
    assert.equal(isReadingChat('a', { pathname: '/chat/b', focused: true }), false);
  });
});
