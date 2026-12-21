import { Link } from 'react-router-dom';
import { previewText } from '../../utils/chatImage.js';
import { formatTimeAgo } from '../../utils/formatters.js';
import { conversationTitle, isGroup, memberCountText } from '../../utils/groupChat.js';
import HexAvatar from '../HexAvatar.jsx';

function Preview({ conversation, meId }) {
  if (conversation.status === 'pending' && conversation.isRequester) {
    return <span className="italic">Request sent</span>;
  }
  if (isGroup(conversation) && conversation.status === 'pending') {
    return (
      <span>
        u/{conversation.owner?.username} invited you · {memberCountText(conversation.memberCount)}
      </span>
    );
  }
  const last = conversation.lastMessage;
  if (!last) return <span className="italic">No messages yet</span>;
  let prefix = '';
  if (last.sender === meId) prefix = 'You: ';
  else if (last.senderUsername) prefix = `u/${last.senderUsername}: `;
  return (
    <span>
      {prefix}
      {last.deleted ? <span className="italic">Message deleted</span> : previewText(last)}
    </span>
  );
}

export default function ConversationList({
  tab,
  onTabChange,
  items,
  activeId,
  meId,
  loading,
  error,
  onRetry,
  hasMore,
  loadingMore,
  onLoadMore,
  requestsCount,
  onNewGroup,
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex border-b border-hive-border" role="tablist">
        {[
          { id: 'chats', label: 'Chats' },
          { id: 'requests', label: 'Requests', count: requestsCount },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => onTabChange(item.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition ${
              tab === item.id
                ? 'border-hive-honey text-hive-ink'
                : 'border-transparent text-hive-muted hover:text-hive-ink'
            }`}
          >
            {item.label}
            {item.count > 0 && (
              <span className="rounded-full bg-hive-honey px-1.5 text-[10px] font-extrabold text-[#FFFDF8] dark:text-[#1F170E]">
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'chats' && (
        <button
          type="button"
          onClick={onNewGroup}
          className="border-b border-hive-border px-3 py-2.5 text-left text-xs font-bold text-hive-honey transition hover:bg-hive-nectarSoft"
        >
          + New group
        </button>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading && (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-hive-recessed" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="p-4 text-center text-xs text-hive-muted">
            <p className="font-semibold text-hive-secondary">Couldn&apos;t load chats.</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 font-bold text-hive-honey hover:underline"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="px-4 py-10 text-center text-xs text-hive-muted">
            <p className="font-semibold text-hive-secondary">
              {tab === 'requests' ? 'No chat requests' : 'No chats yet'}
            </p>
            <p className="mt-1">
              {tab === 'requests'
                ? 'Messages from new people show up here first.'
                : 'Open someone’s profile and press Chat to start one.'}
            </p>
          </div>
        )}

        {!loading &&
          !error &&
          items.map((conversation) => {
            const other = conversation.otherUser || {};
            const title = conversationTitle(conversation);
            const active = conversation._id === activeId;
            const unread = conversation.unreadCount > 0 && conversation.status === 'accepted';
            return (
              <Link
                key={conversation._id}
                to={
                  tab === 'requests'
                    ? `/chat/${conversation._id}?tab=requests`
                    : `/chat/${conversation._id}`
                }
                className={`flex items-center gap-3 px-3 py-3 transition hover:bg-hive-nectarSoft ${
                  active ? 'bg-hive-nectarSoft' : ''
                }`}
              >
                <HexAvatar name={other.displayName || title} src={other.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`truncate text-sm text-hive-ink ${unread ? 'font-extrabold' : 'font-semibold'}`}
                    >
                      {title}
                    </span>
                    <span className="shrink-0 text-[11px] text-hive-muted">
                      {conversation.lastMessageAt ? formatTimeAgo(conversation.lastMessageAt) : ''}
                    </span>
                  </div>
                  <p
                    className={`truncate text-xs ${unread ? 'font-semibold text-hive-ink' : 'text-hive-muted'}`}
                  >
                    <Preview conversation={conversation} meId={meId} />
                  </p>
                </div>
                {unread && (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-hive-honey"
                    aria-label="Unread"
                  />
                )}
              </Link>
            );
          })}

        {!loading && hasMore && (
          <div className="p-3 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="text-xs font-bold text-hive-honey hover:underline disabled:opacity-50"
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
