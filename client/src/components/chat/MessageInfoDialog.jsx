import { useEffect, useState } from 'react';
import api from '../../api/index.js';
import { previewText } from '../../utils/chatImage.js';
import { groupInfoSections, messageInfoRows, sentRows } from '../../utils/messageInfo.js';
import HexAvatar from '../HexAvatar.jsx';
import ChatDialog from './ChatDialog.jsx';

const SECTION_TICKS = {
  seen: { marks: '✓✓', className: 'text-hive-honey' },
  delivered: { marks: '✓✓', className: 'text-hive-muted' },
  waiting: { marks: '✓', className: 'text-hive-muted' },
};

function InfoRows({ rows }) {
  return (
    <dl className="mt-3 divide-y divide-hive-border">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-xs font-bold text-hive-secondary">
            <span aria-hidden="true" className={row.done ? 'text-hive-honey' : 'text-hive-muted'}>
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
  );
}

function InfoSection({ section }) {
  const ticks = SECTION_TICKS[section.id];
  return (
    <section className="mt-3">
      <h3 className="flex items-center gap-2 text-xs font-bold text-hive-secondary">
        <span aria-hidden="true" className={`tracking-[-0.2em] ${ticks.className}`}>
          {ticks.marks}
        </span>
        <span className="flex-1">{section.label}</span>
        <span className="font-semibold text-hive-muted">{section.people.length}</span>
      </h3>
      <ul className="mt-1.5 divide-y divide-hive-border rounded-xl border border-hive-border px-3">
        {section.people.map(({ user, lines }) => (
          <li key={user._id} className="flex items-center gap-2.5 py-2">
            <HexAvatar name={user.displayName || user.username} src={user.avatarUrl} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-hive-ink">u/{user.username}</p>
              {lines.map((line) => (
                <p key={line.label} className="text-[11px] text-hive-muted">
                  {line.label} {line.value}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function MessageInfoDialog({ conversationId, message, group = false, onClose }) {
  const [state, setState] = useState({ status: 'loading', info: null });

  useEffect(() => {
    let active = true;
    setState({ status: 'loading', info: null });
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
        <>
          <InfoRows rows={(group ? sentRows : messageInfoRows)(state.info)} />
          {group &&
            groupInfoSections(state.info.recipients).map((section) => (
              <InfoSection key={section.id} section={section} />
            ))}
        </>
      )}
    </ChatDialog>
  );
}
