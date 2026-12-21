import { useEffect, useId, useRef, useState } from 'react';
import api from '../../api/index.js';
import { peopleQuery, rankPeople } from '../../utils/groupChat.js';
import HexAvatar from '../HexAvatar.jsx';

const DEBOUNCE_MS = 200;
const SEARCH_LIMIT = 50;
const NO_RESULTS = { query: '', users: [], failed: false };

export default function PeoplePicker({ label, selected, onChange, hiddenIds = [], disabled }) {
  const id = useId();
  const inputRef = useRef(null);
  const activeRef = useRef(null);
  const [text, setText] = useState('');
  const [results, setResults] = useState(NO_RESULTS);
  const [activeIndex, setActiveIndex] = useState(0);
  const query = peopleQuery(text);
  const ready = results.query === query;
  const options = ready
    ? rankPeople(results.users, query, [...hiddenIds, ...selected.map((user) => user._id)])
    : [];
  const safeIndex = options.length > 0 ? Math.min(activeIndex, options.length - 1) : -1;
  const active = safeIndex >= 0 ? options[safeIndex] : undefined;

  useEffect(() => {
    setActiveIndex(0);
    if (!query) {
      setResults(NO_RESULTS);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await api.search.query(
          { q: query, type: 'users', limit: SEARCH_LIMIT },
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        setResults({ query, users: res.data?.users || [], failed: false });
      } catch {
        if (!controller.signal.aborted) setResults({ query, users: [], failed: true });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [active?._id]);

  function add(user) {
    onChange([...selected, user]);
    setText('');
    inputRef.current?.focus();
  }

  function remove(user) {
    onChange(selected.filter((person) => person._id !== user._id));
    inputRef.current?.focus();
  }

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Backspace' && !text && selected.length > 0) {
      remove(selected.at(-1));
      return;
    }
    if (!query) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      setText('');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active) add(active);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => {
        const current = Math.min(index, options.length - 1);
        return (current + step + options.length) % options.length;
      });
    }
  }

  let status = '';
  if (query && !ready) status = 'Searching…';
  else if (query && results.failed) status = 'Couldn’t search. Please try again.';
  else if (query && options.length === 0) status = `Nobody to add for “${query}”`;

  return (
    <div>
      <label htmlFor={`${id}-input`} className="block text-xs font-bold text-hive-secondary">
        {label}
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-xl border border-hive-border bg-hive-elevated px-2 py-1.5 focus-within:border-hive-honey">
        {selected.map((user) => (
          <span
            key={user._id}
            className="flex max-w-full items-center gap-1 rounded-full bg-hive-recessed py-0.5 pl-2.5 pr-1 text-xs font-semibold text-hive-ink"
          >
            <span className="truncate">u/{user.username}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => remove(user)}
              aria-label={`Remove u/${user.username}`}
              className="rounded-full px-1 text-hive-muted hover:text-hive-ink"
            >
              ✕
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={`${id}-input`}
          type="text"
          role="combobox"
          value={text}
          maxLength={50}
          disabled={disabled}
          placeholder={selected.length === 0 ? 'Search by username' : ''}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={active ? `${id}-${active._id}` : undefined}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className="min-w-[8rem] flex-1 bg-transparent px-1 py-0.5 text-sm text-hive-ink placeholder:text-hive-muted focus:outline-none"
        />
      </div>

      <p role="status" className={status ? 'mt-1.5 px-1 text-xs text-hive-muted' : 'sr-only'}>
        {status}
      </p>

      {options.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="People"
          className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-hive-border bg-hive-elevated p-1"
        >
          {options.map((user, index) => (
            <li
              key={user._id}
              ref={index === safeIndex ? activeRef : null}
              id={`${id}-${user._id}`}
              role="option"
              aria-selected={index === safeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (!disabled) add(user);
              }}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-hive-recessed ${
                index === safeIndex ? 'bg-hive-recessed' : ''
              }`}
            >
              <HexAvatar name={user.displayName || user.username} src={user.avatarUrl} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-hive-ink">
                  u/{user.username}
                </span>
                {user.displayName && (
                  <span className="block truncate text-[11px] text-hive-muted">
                    {user.displayName}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
