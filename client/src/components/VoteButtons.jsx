import { useEffect, useRef, useState } from 'react';
import { votePost, voteComment } from '../api/votes.js';
import './VoteButtons.css';

function formatScore(n) {
  const abs = Math.abs(n);

  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  if (abs >= 1_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }

  return String(n);
}

function Arrow({ filled, down }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={down ? { transform: 'rotate(180deg)' } : undefined}
    >
      <path
        d="M12 3 3.5 12.5H9V21h6v-8.5h5.5z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Reusable Reddit-style voting component.
 *
 * Supports both posts and comments.
 *
 * Vote values:
 *  1 = Upvote
 * -1 = Downvote
 *  0 = No vote
 */
export default function VoteButtons({
  postId,
  commentId,
  targetType = 'Post',
  score = 0,
  userVote = 0,
  isAuthenticated,
  onRequireLogin,
  onVoteChange,
}) {
  const [view, setView] = useState({
    score,
    vote: userVote,
  });

  const [error, setError] = useState('');

  // Last state confirmed by the server.
  const confirmed = useRef({
    score,
    vote: userVote,
  });

  // Latest vote requested by the user.
  const desired = useRef(userVote);

  // Prevent overlapping API requests.
  const inFlight = useRef(false);

  // Track mount status and active target to ignore stale responses.
  const isMounted = useRef(true);
  const targetGeneration = useRef(0);
  const targetId = targetType === 'Comment' ? commentId : postId;
  const prevTargetKey = useRef(`${targetType}:${targetId}`);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  // Reset on target change, or synchronize with updated parent data when idle.
  useEffect(() => {
    const nextKey = `${targetType}:${targetId}`;
    const targetChanged = prevTargetKey.current !== nextKey;

    if (targetChanged) {
      prevTargetKey.current = nextKey;
      targetGeneration.current += 1;
      inFlight.current = false;
      setError('');
    } else if (inFlight.current) {
      return;
    }

    confirmed.current = {
      score,
      vote: userVote,
    };

    desired.current = userVote;

    setView({
      score,
      vote: userVote,
    });
  }, [targetType, targetId, score, userVote]);

  // Process voting requests sequentially.
  const flush = async () => {
    if (inFlight.current) return;

    const generation = targetGeneration.current;
    inFlight.current = true;

    try {
      while (desired.current !== confirmed.current.vote) {
        const sent = desired.current;

        let data;

        try {
          data =
            targetType === 'Comment'
              ? await voteComment(commentId, sent)
              : await votePost(postId, sent);
        } catch (err) {
          if (!isMounted.current || targetGeneration.current !== generation) {
            return;
          }

          // Restore the last confirmed state.
          desired.current = confirmed.current.vote;

          setView({ ...confirmed.current });

          setError(err.message || 'Could not save vote');

          if (err.status === 401) {
            onRequireLogin?.();
          }

          return;
        }

        if (!isMounted.current || targetGeneration.current !== generation) {
          return;
        }

        // Update the server-confirmed state.
        confirmed.current = {
          score: data.score,
          vote: data.userVote,
        };

        // Recalculate the optimistic score using
        // the latest confirmed server response.
        setView({
          vote: desired.current,
          score: confirmed.current.score + (desired.current - confirmed.current.vote),
        });

        onVoteChange?.(data);
      }
    } finally {
      if (targetGeneration.current === generation) {
        inFlight.current = false;
      }
    }
  };

  const handleClick = (event, clicked) => {
    event.preventDefault();
    event.stopPropagation();

    if (!isAuthenticated) {
      onRequireLogin?.();
      return;
    }

    setError('');

    // Clicking the active arrow removes the vote.
    const next = clicked === desired.current ? 0 : clicked;

    desired.current = next;

    // Update the UI immediately.
    setView({
      vote: next,
      score: confirmed.current.score + (next - confirmed.current.vote),
    });

    void flush();
  };

  const stateClass = view.vote === 1 ? 'vote-pill--up' : view.vote === -1 ? 'vote-pill--down' : '';

  return (
    <div className="vote-wrapper">
      <div className={`vote-pill ${stateClass}`}>
        <button
          type="button"
          className="vote-pill__btn vote-pill__btn--up"
          aria-label="Upvote"
          aria-pressed={view.vote === 1}
          onClick={(e) => handleClick(e, 1)}
        >
          <Arrow filled={view.vote === 1} />
        </button>

        <span className="vote-pill__score" aria-live="polite" title={String(view.score)}>
          {formatScore(view.score)}
        </span>

        <button
          type="button"
          className="vote-pill__btn vote-pill__btn--down"
          aria-label="Downvote"
          aria-pressed={view.vote === -1}
          onClick={(e) => handleClick(e, -1)}
        >
          <Arrow filled={view.vote === -1} down />
        </button>
      </div>

      {error && (
        <span className="vote-pill__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
