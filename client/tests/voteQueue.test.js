import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createVoteQueueManager } from '../src/utils/voteQueue.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createVoteQueueManager', () => {
  it('applies immediate optimistic score and confirms with server response', async () => {
    const optimisticEvents = [];
    const confirmedEvents = [];

    const manager = createVoteQueueManager({
      sendVote: async (_id, value) => ({
        score: 10 + value,
        upvoteCount: value === 1 ? 11 : 10,
        downvoteCount: 0,
        userVote: value,
      }),
      onOptimistic: (ev) => optimisticEvents.push(ev),
      onConfirmed: (ev) => confirmedEvents.push(ev),
    });

    await manager.submit({ targetId: 'p1', requestedValue: 1, currentVote: 0, currentScore: 10 });

    assert.deepEqual(optimisticEvents, [{ targetId: 'p1', userVote: 1, score: 11, meta: null }]);
    assert.equal(confirmedEvents.length, 1);
    assert.equal(confirmedEvents[0].optimisticVote, 1);
    assert.equal(confirmedEvents[0].optimisticScore, 11);
    assert.equal(confirmedEvents[0].voteDelta, 1);
  });

  it('serializes rapid clicks without racing and coalesces intermediate toggles', async () => {
    const first = deferred();
    const second = deferred();
    const sent = [];
    const optimistic = [];
    const confirmed = [];

    const manager = createVoteQueueManager({
      sendVote: (_id, value) => {
        sent.push(value);
        return sent.length === 1 ? first.promise : second.promise;
      },
      onOptimistic: (ev) => optimistic.push({ vote: ev.userVote, score: ev.score }),
      onConfirmed: (ev) =>
        confirmed.push({
          vote: ev.optimisticVote,
          score: ev.optimisticScore,
          delta: ev.voteDelta,
        }),
    });

    // User clicks upvote -> downvote -> downvote again (remove) before first request resolves
    const p = manager.submit({
      targetId: 'p1',
      requestedValue: 1,
      currentVote: 0,
      currentScore: 5,
    });
    manager.submit({ targetId: 'p1', requestedValue: -1, currentVote: 1, currentScore: 6 });
    manager.submit({ targetId: 'p1', requestedValue: -1, currentVote: -1, currentScore: 4 });

    assert.deepEqual(sent, [1]);
    assert.deepEqual(optimistic, [
      { vote: 1, score: 6 },
      { vote: -1, score: 4 },
      { vote: 0, score: 5 },
    ]);

    // Server confirms first request (+1); queue should send final desired state (0), skipping -1
    first.resolve({ score: 6, userVote: 1 });
    await Promise.resolve();
    await Promise.resolve();

    assert.deepEqual(sent, [1, 0]);
    second.resolve({ score: 5, userVote: 0 });
    await p;

    assert.deepEqual(confirmed, [
      { vote: 0, score: 5, delta: 1 },
      { vote: 0, score: 5, delta: -1 },
    ]);
  });

  it('rolls back to confirmed state when the API rejects', async () => {
    const errors = [];
    const manager = createVoteQueueManager({
      sendVote: async () => {
        throw new Error('Network down');
      },
      onError: (ev) => errors.push(ev),
    });

    await manager.submit({ targetId: 'p2', requestedValue: 1, currentVote: -1, currentScore: 3 });

    assert.equal(errors.length, 1);
    assert.equal(errors[0].confirmedVote, -1);
    assert.equal(errors[0].confirmedScore, 3);
    assert.equal(errors[0].err.message, 'Network down');
  });

  it('ignores stale responses after reset()', async () => {
    const req = deferred();
    let confirmedCalls = 0;
    const manager = createVoteQueueManager({
      sendVote: () => req.promise,
      onConfirmed: () => {
        confirmedCalls += 1;
      },
    });

    const p = manager.submit({ targetId: 'p3', requestedValue: 1, currentVote: 0, currentScore: 1 });
    manager.reset();
    req.resolve({ score: 2, userVote: 1 });
    await p;

    assert.equal(confirmedCalls, 0);
  });
});
