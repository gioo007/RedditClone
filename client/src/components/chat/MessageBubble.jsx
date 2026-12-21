import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CHAT_REACTIONS, groupReactions } from '../../utils/chatMessages.js';
import { formatTimeAgo } from '../../utils/formatters.js';
import { seenByText } from '../../utils/groupChat.js';
import ChatImage from './ChatImage.jsx';

const MAX_MESSAGE_LENGTH = 2000;
const LONG_PRESS_MS = 420;
const LONG_PRESS_MOVE_PX = 8;

const TICKS = {
  sent: { marks: '✓', label: 'Sent', className: 'text-hive-muted' },
  delivered: { marks: '✓✓', label: 'Delivered', className: 'text-hive-muted' },
  seen: { marks: '✓✓', label: 'Seen', className: 'font-bold text-hive-honey' },
};

function ReplyArrowIcon({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function SmilePlusIcon({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5s1.4 2 3.5 2 3.5-2 3.5-2" />
      <circle cx="9" cy="10" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function MoreDotsIcon({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

function Ticks({ receipt }) {
  const tick = TICKS[receipt];
  if (!tick) return null;
  return (
    <span className={`tracking-[-0.2em] ${tick.className}`} title={tick.label}>
      <span aria-hidden="true">{tick.marks}</span>
      <span className="sr-only">{tick.label}</span>
    </span>
  );
}

function replyPreviewText(reply) {
  if (!reply) return '';
  if (reply.deleted) return 'Deleted message';
  if (reply.body) return reply.body;
  if (reply.image) return 'Photo';
  return 'Message';
}

function BubbleMenu({
  x,
  y,
  own,
  myEmoji,
  canReact,
  canReply,
  onReact,
  onReply,
  onInfo,
  onEdit,
  onDelete,
  onClose,
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    const firstFocusable = menuRef.current?.querySelector('button');
    firstFocusable?.focus();

    function handleKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function handlePointer(event) {
      if (!menuRef.current?.contains(event.target)) onClose();
    }
    window.addEventListener('keydown', handleKey);
    window.addEventListener('pointerdown', handlePointer);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('pointerdown', handlePointer);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const menuWidth = canReact ? 268 : 170;
  const menuHeight = own ? 200 : 112;
  const left = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8));
  const itemClass =
    'w-full rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-hive-recessed focus:bg-hive-recessed focus:outline-none';

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left, top }}
      className="fixed z-50 min-w-[168px] rounded-2xl border border-hive-border bg-hive-elevated p-1.5 shadow-hivePop"
    >
      {canReact && (
        <div
          className="mb-1 flex items-center justify-between gap-0.5 border-b border-hive-border pb-1.5"
          role="group"
          aria-label="Quick reactions"
        >
          {CHAT_REACTIONS.map((emoji) => {
            const active = myEmoji === emoji;
            return (
              <button
                key={emoji}
                type="button"
                aria-label={active ? `Remove ${emoji} reaction` : `React with ${emoji}`}
                aria-pressed={active}
                onClick={() => {
                  onClose();
                  onReact(emoji);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-full text-base transition active:scale-90 ${
                  active ? 'bg-hive-nectar ring-1 ring-hive-honey/60' : 'hover:bg-hive-recessed'
                }`}
              >
                {emoji}
              </button>
            );
          })}
        </div>
      )}

      {canReply && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onReply();
          }}
          className={`${itemClass} text-hive-ink`}
        >
          Reply
        </button>
      )}

      {own && onInfo && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onInfo();
          }}
          className={`${itemClass} text-hive-ink`}
        >
          Message info
        </button>
      )}
      {own && onEdit && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onEdit();
          }}
          className={`${itemClass} text-hive-ink`}
        >
          Edit message
        </button>
      )}
      {own && onDelete && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onDelete();
          }}
          className={`${itemClass} text-red-600`}
        >
          Delete message
        </button>
      )}
    </div>
  );
}

function ReactionPickerPopover({ triggerRef, rect, myEmoji, onSelect, onClose }) {
  const pickerRef = useRef(null);

  useEffect(() => {
    function handleKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function handlePointer(event) {
      if (
        !pickerRef.current?.contains(event.target) &&
        !triggerRef?.current?.contains(event.target)
      ) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    window.addEventListener('pointerdown', handlePointer);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('pointerdown', handlePointer);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose, triggerRef]);

  const pickerWidth = 224;
  const pickerHeight = 40;
  const anchorLeft = rect ? rect.left + rect.width / 2 - pickerWidth / 2 : 8;
  const left = Math.max(8, Math.min(anchorLeft, window.innerWidth - pickerWidth - 8));
  const aboveTop = rect ? rect.top - pickerHeight - 6 : 8;
  const belowTop = rect ? rect.bottom + 6 : 8;
  const top =
    aboveTop >= 8
      ? aboveTop
      : Math.max(8, Math.min(belowTop, window.innerHeight - pickerHeight - 8));

  return (
    <div
      ref={pickerRef}
      role="group"
      aria-label="Choose a reaction"
      style={{ left, top }}
      className="fixed z-50 flex items-center gap-0.5 rounded-full border border-hive-border bg-hive-elevated px-1.5 py-1 shadow-hivePop"
    >
      {CHAT_REACTIONS.map((emoji) => {
        const active = myEmoji === emoji;
        return (
          <button
            key={emoji}
            type="button"
            aria-label={active ? `Remove ${emoji} reaction` : `React with ${emoji}`}
            aria-pressed={active}
            onClick={() => {
              onClose();
              onSelect(emoji);
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-full text-base transition active:scale-90 ${
              active ? 'bg-hive-nectar ring-1 ring-hive-honey/60' : 'hover:bg-hive-recessed'
            }`}
          >
            {emoji}
          </button>
        );
      })}
    </div>
  );
}

function BubbleEditor({ initial, onSave, onCancel }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const trimmed = text.trim();
  const canSave = !saving && trimmed.length > 0 && text.length <= MAX_MESSAGE_LENGTH;

  async function save() {
    if (!canSave) return;
    if (trimmed === initial) {
      onCancel();
      return;
    }
    setSaving(true);
    const saved = await onSave(trimmed);
    if (!saved) setSaving(false);
  }

  return (
    <div className="w-72 max-w-full rounded-2xl border border-hive-honey bg-hive-elevated p-2">
      <label className="sr-only" htmlFor="chat-edit-message">
        Edit message
      </label>
      <textarea
        id="chat-edit-message"
        autoFocus
        rows={2}
        value={text}
        disabled={saving}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          }
        }}
        className="w-full resize-none rounded-xl bg-transparent px-2 py-1 text-sm text-hive-ink focus:outline-none"
      />
      <div className="mt-1 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full px-3 py-1 text-xs font-bold text-hive-secondary hover:bg-hive-recessed"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="rounded-full bg-hive-honey px-3 py-1 text-xs font-bold text-[#FFFDF8] disabled:opacity-50 dark:text-[#1F170E]"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

export default function MessageBubble({
  message,
  own,
  senderName = '',
  meId,
  otherUsername,
  replyAuthorLabel: replyAuthorProp = '',
  canInteract = true,
  highlighted = false,
  onRetry,
  onInfo,
  onEdit,
  onDelete,
  onReply,
  onReact,
  onJumpToMessage,
}) {
  const [menu, setMenu] = useState(null);
  const [pickerPos, setPickerPos] = useState(null);
  const [editing, setEditing] = useState(false);
  const pickerTriggerRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressOriginRef = useRef(null);
  const longPressFiredRef = useRef(false);

  useEffect(() => () => clearTimeout(longPressTimerRef.current), []);

  useEffect(() => {
    if (message.deleted) {
      setEditing(false);
      setMenu(null);
      setPickerPos(null);
    }
  }, [message.deleted]);

  const pickerOpen = Boolean(pickerPos);

  const status = message.failed ? 'failed' : message.pending ? 'pending' : 'sent';
  const isActionable = status === 'sent' && !message.deleted;
  const canReply = isActionable && canInteract && Boolean(onReply);
  const canReact = isActionable && canInteract && Boolean(onReact);
  const hasOwnMenu = own && isActionable && Boolean(onInfo && onEdit && onDelete);
  const hasAnyMenu = canReply || canReact || hasOwnMenu;

  const groupedReactions = groupReactions(message.reactions, meId);
  const myReaction = (message.reactions || []).find((r) => String(r.user) === String(meId));
  const myEmoji = myReaction?.emoji || null;

  function openMenuAt(x, y) {
    setPickerPos(null);
    setMenu({ x, y });
  }

  function handleContextMenu(event) {
    if (!hasAnyMenu) return;
    event.preventDefault();
    openMenuAt(event.clientX, event.clientY);
  }

  function handlePointerDown(event) {
    if (!hasAnyMenu || event.pointerType !== 'touch') return;
    longPressFiredRef.current = false;
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      openMenuAt(event.clientX, event.clientY);
    }, LONG_PRESS_MS);
  }

  function handleClickCapture(event) {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handlePointerMove(event) {
    if (!longPressOriginRef.current) return;
    const dx = Math.abs(event.clientX - longPressOriginRef.current.x);
    const dy = Math.abs(event.clientY - longPressOriginRef.current.y);
    if (dx > LONG_PRESS_MOVE_PX || dy > LONG_PRESS_MOVE_PX) {
      clearTimeout(longPressTimerRef.current);
      longPressOriginRef.current = null;
    }
  }

  function cancelLongPress() {
    clearTimeout(longPressTimerRef.current);
    longPressOriginRef.current = null;
  }

  const replyAuthorLabel =
    replyAuthorProp ||
    (message.replyTo
      ? String(message.replyTo.sender) === String(meId)
        ? 'You'
        : otherUsername
          ? `u/${otherUsername}`
          : 'Message'
      : '');

  return (
    <div
      id={`msg-${message._id}`}
      className={`group/msg flex scroll-mt-16 rounded-2xl transition duration-300 ${
        own ? 'justify-end' : 'justify-start'
      } ${highlighted ? 'bg-hive-nectar/65 px-1.5 py-1 -mx-1.5' : ''}`}
    >
      <div
        className={`flex max-w-[82%] flex-col sm:max-w-[76%] ${own ? 'items-end' : 'items-start'}`}
      >
        {senderName && (
          <Link
            to={`/u/${senderName}`}
            className="mb-0.5 max-w-full truncate px-1 text-[11px] font-bold text-hive-secondary hover:underline"
          >
            u/{senderName}
          </Link>
        )}
        {message.deleted ? (
          <div className="rounded-2xl border border-dashed border-hive-border px-3.5 py-2 text-sm italic text-hive-muted">
            This message was deleted
          </div>
        ) : editing ? (
          <BubbleEditor
            initial={message.body}
            onCancel={() => setEditing(false)}
            onSave={async (text) => {
              const saved = await onEdit(message, text);
              if (saved) setEditing(false);
              return saved;
            }}
          />
        ) : (
          <div
            className={`relative flex items-center gap-1.5 ${
              own ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            <div
              onContextMenu={handleContextMenu}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onClickCapture={handleClickCapture}
              className={`min-w-0 whitespace-pre-wrap break-words rounded-2xl text-sm leading-relaxed [overflow-wrap:anywhere] ${
                message.image ? 'p-1.5' : 'px-3.5 py-2'
              } ${
                own
                  ? 'rounded-br-md bg-hive-honey text-[#FFFDF8] dark:text-[#1F170E]'
                  : 'rounded-bl-md bg-hive-recessed text-hive-ink'
              } ${status === 'pending' ? 'opacity-70' : ''} ${
                status === 'failed' ? 'ring-2 ring-red-500/70' : ''
              }`}
            >
              {message.replyTo && (
                <button
                  type="button"
                  onClick={() => onJumpToMessage?.(message.replyTo._id)}
                  className={`mb-1.5 flex w-full flex-col rounded-xl border px-2.5 py-1.5 text-left transition ${
                    own
                      ? 'border-black/15 bg-black/10 text-[#FFFDF8]/95 hover:bg-black/15 dark:border-black/20 dark:bg-black/15 dark:text-[#1F170E]'
                      : 'border-hive-border bg-hive-surface/80 text-hive-ink hover:bg-hive-surface'
                  }`}
                >
                  <span
                    className={`flex items-center gap-1 text-[11px] font-bold ${
                      own ? 'opacity-90' : 'text-hive-honey'
                    }`}
                  >
                    <ReplyArrowIcon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{replyAuthorLabel}</span>
                  </span>
                  <span
                    className={`mt-0.5 truncate text-xs ${
                      message.replyTo.deleted ? 'italic opacity-75' : 'opacity-85'
                    }`}
                  >
                    {replyPreviewText(message.replyTo)}
                  </span>
                </button>
              )}

              {message.image && <ChatImage message={message} />}
              {message.image && message.body ? (
                <p className="max-w-[260px] px-2 pb-0.5 pt-1.5">{message.body}</p>
              ) : (
                message.body
              )}
            </div>

            {hasAnyMenu && (
              <div
                className={`relative flex shrink-0 items-center gap-0.5 transition-opacity duration-150 ${
                  pickerOpen
                    ? 'opacity-100'
                    : 'opacity-70 sm:opacity-0 sm:group-hover/msg:opacity-100 sm:group-focus-within/msg:opacity-100'
                }`}
              >
                {pickerOpen && canReact && (
                  <ReactionPickerPopover
                    triggerRef={pickerTriggerRef}
                    rect={pickerPos}
                    myEmoji={myEmoji}
                    onSelect={(emoji) => onReact(message, emoji)}
                    onClose={() => setPickerPos(null)}
                  />
                )}

                {canReact && (
                  <button
                    ref={pickerTriggerRef}
                    type="button"
                    aria-label="React to message"
                    aria-expanded={pickerOpen}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setPickerPos((current) => (current ? null : rect));
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink active:scale-95"
                  >
                    <SmilePlusIcon className="h-3.5 w-3.5" />
                  </button>
                )}

                {canReply && (
                  <button
                    type="button"
                    aria-label="Reply to message"
                    onClick={() => onReply(message)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink active:scale-95"
                  >
                    <ReplyArrowIcon className="h-3.5 w-3.5" />
                  </button>
                )}

                {hasOwnMenu && (
                  <button
                    type="button"
                    aria-label="Message options"
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenuAt(rect.left, rect.bottom + 4);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink active:scale-95"
                  >
                    <MoreDotsIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!editing && !message.deleted && groupedReactions.length > 0 && (
          <div
            className={`mt-1 flex flex-wrap gap-1 px-1 ${own ? 'justify-end' : 'justify-start'}`}
            role="group"
            aria-label="Message reactions"
          >
            {groupedReactions.map(({ emoji, count, reactedByMe }) => (
              <button
                key={emoji}
                type="button"
                disabled={!canReact}
                onClick={() => canReact && onReact(message, emoji)}
                aria-pressed={reactedByMe}
                aria-label={`${emoji} ${count}${reactedByMe ? ', you reacted' : ''}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition active:scale-95 disabled:cursor-default ${
                  reactedByMe
                    ? 'border-hive-honey/70 bg-hive-nectar font-bold text-hive-ink'
                    : 'border-hive-border bg-hive-elevated text-hive-secondary hover:border-hive-borderStrong'
                }`}
              >
                <span aria-hidden="true">{emoji}</span>
                {count > 1 && <span className="tabular-nums text-[11px]">{count}</span>}
              </button>
            ))}
          </div>
        )}

        <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-hive-muted">
          {status === 'pending' && <span>Sending…</span>}
          {status === 'sent' && <span>{formatTimeAgo(message.createdAt)}</span>}
          {status === 'sent' && message.edited && !message.deleted && <span>· edited</span>}
          {own && status === 'sent' && !message.deleted && (
            <>
              <Ticks receipt={message.receipt} />
              {seenByText(message) && <span>{seenByText(message)}</span>}
            </>
          )}
          {status === 'failed' && (
            <>
              <span className="font-semibold text-red-600">Not sent</span>
              <button
                type="button"
                onClick={() => onRetry?.(message)}
                className="font-bold text-hive-honey hover:underline"
              >
                Retry
              </button>
            </>
          )}
        </div>
      </div>

      {menu && isActionable && (
        <BubbleMenu
          x={menu.x}
          y={menu.y}
          own={own}
          myEmoji={myEmoji}
          canReact={canReact}
          canReply={canReply}
          onClose={() => setMenu(null)}
          onReact={(emoji) => onReact(message, emoji)}
          onReply={() => onReply(message)}
          onInfo={hasOwnMenu ? () => onInfo(message) : null}
          onEdit={hasOwnMenu ? () => setEditing(true) : null}
          onDelete={hasOwnMenu ? () => onDelete(message) : null}
        />
      )}
    </div>
  );
}
