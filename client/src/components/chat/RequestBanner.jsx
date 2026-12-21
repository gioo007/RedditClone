import { isGroup } from '../../utils/groupChat.js';

export default function RequestBanner({ conversation, busy, onAccept, onIgnore }) {
  const group = isGroup(conversation);
  const name = (group ? conversation.owner : conversation.otherUser)?.username || 'someone';

  if (conversation.status === 'pending' && !conversation.isRequester) {
    return (
      <div className="border-b border-hive-border bg-hive-nectarSoft/60 px-4 py-3">
        <p className="text-sm font-bold text-hive-ink">
          {group ? `u/${name} invited you to ${conversation.name}` : `u/${name} wants to chat`}
        </p>
        <p className="mt-0.5 text-xs text-hive-secondary">
          {group ? 'Accept to read and reply.' : 'Accept to reply.'} If you ignore it, u/{name}{' '}
          won&apos;t be told.
        </p>
        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
          >
            Accept
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onIgnore}
            className="rounded-full border border-hive-border px-4 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed disabled:opacity-50"
          >
            Ignore
          </button>
        </div>
      </div>
    );
  }

  if (conversation.status === 'pending' && conversation.isRequester) {
    return (
      <div className="border-b border-hive-border bg-hive-recessed/60 px-4 py-2.5 text-xs font-semibold text-hive-secondary">
        Request sent. Waiting for u/{name} to accept before you can send more.
      </div>
    );
  }

  if (conversation.status === 'ignored') {
    return (
      <div className="border-b border-hive-border bg-hive-recessed/60 px-4 py-2.5 text-xs font-semibold text-hive-secondary">
        You ignored this chat request.
      </div>
    );
  }

  return null;
}
