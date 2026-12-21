import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatTimeAgo } from '../../utils/formatters.js';
import { seenByText } from '../../utils/groupChat.js';
import ChatImage from './ChatImage.jsx';

const MAX_MESSAGE_LENGTH = 2000;

const TICKS = {
  sent: { marks: '✓', label: 'Sent', className: 'text-hive-muted' },
  delivered: { marks: '✓✓', label: 'Delivered', className: 'text-hive-muted' },
  seen: { marks: '✓✓', label: 'Seen', className: 'font-bold text-hive-honey' },
};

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

function BubbleMenu({ x, y, onInfo, onEdit, onDelete, onClose }) {
  const buttonRef = useRef(null);

  useEffect(() => {
    buttonRef.current?.focus();
    function handleKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function handlePointer(event) {
      if (!buttonRef.current?.parentElement?.contains(event.target)) onClose();
    }
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handlePointer);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const left = Math.min(x, window.innerWidth - 170);
  const top = Math.min(y, window.innerHeight - 136);
  const itemClass =
    'w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-hive-recessed focus:bg-hive-recessed focus:outline-none';

  return (
    <div
      role="menu"
      style={{ left, top }}
      className="fixed z-50 min-w-[150px] rounded-xl border border-hive-border bg-hive-elevated p-1 shadow-hive"
    >
      <button
        ref={buttonRef}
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
  onRetry,
  onInfo,
  onEdit,
  onDelete,
}) {
  const [menu, setMenu] = useState(null);
  const [editing, setEditing] = useState(false);
  const status = message.failed ? 'failed' : message.pending ? 'pending' : 'sent';
  const hasMenu =
    own && status === 'sent' && !message.deleted && Boolean(onInfo && onEdit && onDelete);

  function handleContextMenu(event) {
    if (!hasMenu) return;
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY });
  }

  return (
    <div className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[78%] flex-col ${own ? 'items-end' : 'items-start'}`}>
        {senderName && (
          <Link
            to={`/u/${senderName}`}
            className="mb-0.5 max-w-full truncate px-1 text-[11px] font-bold text-hive-secondary hover:underline"
          >
            u/{senderName}
          </Link>
        )}
        {editing ? (
          <BubbleEditor
            initial={message.body}
            onCancel={() => setEditing(false)}
            onSave={async (text) => {
              const saved = await onEdit(message, text);
              if (saved) setEditing(false);
              return saved;
            }}
          />
        ) : message.deleted ? (
          <div className="rounded-2xl border border-dashed border-hive-border px-3.5 py-2 text-sm italic text-hive-muted">
            This message was deleted
          </div>
        ) : (
          <div
            onContextMenu={handleContextMenu}
            title={hasMenu ? 'Right-click for options' : undefined}
            className={`whitespace-pre-wrap break-words rounded-2xl text-sm leading-relaxed [overflow-wrap:anywhere] ${
              message.image ? 'p-1.5' : 'px-3.5 py-2'
            } ${
              own
                ? 'rounded-br-md bg-hive-honey text-[#FFFDF8] dark:text-[#1F170E]'
                : 'rounded-bl-md bg-hive-recessed text-hive-ink'
            } ${status === 'pending' ? 'opacity-70' : ''} ${
              status === 'failed' ? 'ring-2 ring-red-500/70' : ''
            }`}
          >
            {message.image && <ChatImage message={message} />}
            {message.image && message.body ? (
              <p className="max-w-[260px] px-2 pb-0.5 pt-1.5">{message.body}</p>
            ) : (
              message.body
            )}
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
      {menu && (
        <BubbleMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onInfo={() => onInfo(message)}
          onEdit={() => setEditing(true)}
          onDelete={() => onDelete(message)}
        />
      )}
    </div>
  );
}
