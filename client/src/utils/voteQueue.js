/**
 * Per-target serialized optimistic vote queue.
 *
 * Applies immediate optimistic updates, coalesces rapid clicks (e.g. up -> down -> remove)
 * so only one network request is in flight per target at a time, and rolls back to the last
 * server-confirmed state if a request fails.
 */
export function createVoteQueueManager({ sendVote, onOptimistic, onConfirmed, onError }) {
  const queues = new Map();
  let epoch = 0;

  async function flush(targetId, entry, runEpoch) {
    if (entry.inFlight) return;
    entry.inFlight = true;

    try {
      while (entry.desired !== entry.confirmedVote) {
        if (epoch !== runEpoch) return;

        const sent = entry.desired;
        const prevConfirmedVote = entry.confirmedVote;
        let data;

        try {
          data = await sendVote(targetId, sent);
        } catch (err) {
          if (epoch !== runEpoch) return;
          entry.desired = entry.confirmedVote;
          onError?.({
            targetId,
            err,
            confirmedVote: entry.confirmedVote,
            confirmedScore: entry.confirmedScore,
            meta: entry.meta,
          });
          return;
        }

        if (epoch !== runEpoch) return;

        const confirmedVote = data?.userVote ?? sent;
        const confirmedScore =
          typeof data?.score === 'number'
            ? data.score
            : typeof entry.confirmedScore === 'number'
              ? entry.confirmedScore + (confirmedVote - prevConfirmedVote)
              : 0;
        const voteDelta = confirmedVote - prevConfirmedVote;

        entry.confirmedVote = confirmedVote;
        entry.confirmedScore = confirmedScore;

        const optimisticVote = entry.desired;
        const optimisticScore = confirmedScore + (optimisticVote - confirmedVote);

        onConfirmed?.({
          targetId,
          data,
          voteDelta,
          optimisticVote,
          optimisticScore,
          meta: entry.meta,
        });
      }
    } finally {
      entry.inFlight = false;
      if (queues.get(targetId) === entry && entry.desired === entry.confirmedVote) {
        queues.delete(targetId);
      }
    }
  }

  function submit({ targetId, requestedValue, currentVote = 0, currentScore = null, meta = null }) {
    let entry = queues.get(targetId);
    if (!entry) {
      entry = {
        desired: currentVote,
        confirmedVote: currentVote,
        confirmedScore: typeof currentScore === 'number' ? currentScore : null,
        inFlight: false,
        meta,
      };
      queues.set(targetId, entry);
    } else if (meta !== null) {
      entry.meta = meta;
    }

    const nextVote = entry.desired === requestedValue ? 0 : requestedValue;
    entry.desired = nextVote;

    const optimisticScore =
      typeof entry.confirmedScore === 'number'
        ? entry.confirmedScore + (nextVote - entry.confirmedVote)
        : null;

    onOptimistic?.({
      targetId,
      userVote: nextVote,
      score: optimisticScore,
      meta: entry.meta,
    });

    return flush(targetId, entry, epoch);
  }

  function reset() {
    epoch += 1;
    queues.clear();
  }

  return { submit, reset };
}
