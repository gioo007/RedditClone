import { useEffect, useState } from 'react';
import api from '../../api/index.js';
import { previewText } from '../../utils/chatImage.js';
import { groupInfoRows, messageInfoRows } from '../../utils/messageInfo.js';
import ChatDialog from './ChatDialog.jsx';

export default function MessageInfoDialog({ conversationId, message, group = false, onClose }) {
  const [state, setState] = useState({ status: 'loading', info: null });

  useEffect(() => {
    let active = true;
    api.chat
      .messageInfo(conversationId, message._id)
      .then((res) => {
        if (active) setState({ status: 'ready', info: res.data.info });
      })
      .catch(() => {
        if (active) setState({ status: 'error', info: null });
      });
    return () => {
      active = false;
    };
  }, [conversationId, message._id]);

  return (
    <ChatDialog title="Message info" titleId="message-info-title" onClose={onClose}>
      <p className="mt-3 line-clamp-3 whitespace-pre-wrap break-words rounded-xl bg-hive-recessed px-3 py-2 text-sm text-hive-ink [overflow-wrap:anywhere]">
        {previewText(message)}
      </p>

      {state.status === 'loading' && <p className="mt-4 text-xs text-hive-muted">Loading…</p>}
      {state.status === 'error' && (
        <p className="mt-4 text-xs font-semibold text-red-600">
          Couldn’t load message info. Please try again.
        </p>
      )}
      {state.status === 'ready' && (
        <dl className="mt-4 space-y-2.5">
          {(group ? groupInfoRows : messageInfoRows)(state.info).map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4">
              <dt className="text-xs font-bold text-hive-secondary">
                <span
                  aria-hidden="true"
                  className={row.done ? 'text-hive-honey' : 'text-hive-muted'}
                >
                  {row.done ? '✓' : '○'}
                </span>{' '}
                {row.label}
              </dt>
              <dd
                className={`text-right text-xs ${row.done ? 'text-hive-ink' : 'italic text-hive-muted'}`}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </ChatDialog>
  );
}
