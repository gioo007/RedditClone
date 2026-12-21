import { useState } from 'react';

const MAX_MESSAGE_LENGTH = 2000;
const COUNTER_FROM = 1800;

/**
 * Text box for one message. Enter sends, Shift+Enter adds a new line.
 * `onSend(text)` may return a promise; the box clears as soon as the message is handed off.
 * If that promise resolves to `false` (not sent), the text comes back so it isn't lost.
 */
export default function MessageComposer({ onSend, onTyping, disabled = false, placeholder, hint }) {
  const [text, setText] = useState('');
  const trimmed = text.trim();
  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const canSend = !disabled && trimmed.length > 0 && !tooLong;

  function submit() {
    if (!canSend) return;
    const result = onSend(trimmed);
    setText('');
    Promise.resolve(result).then((sent) => {
      if (sent === false) setText((current) => current || trimmed);
    });
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="border-t border-hive-border bg-hive-surface p-3">
      {hint && <p className="mb-2 text-xs font-semibold text-hive-muted">{hint}</p>}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor="chat-composer" className="sr-only">
          Message
        </label>
        <textarea
          id="chat-composer"
          rows={1}
          value={text}
          disabled={disabled}
          onChange={(event) => {
            setText(event.target.value);
            onTyping?.(event.target.value.trim().length > 0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="max-h-40 min-h-[40px] flex-1 resize-none rounded-2xl border border-hive-border bg-hive-recessed/70 px-3.5 py-2 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:bg-hive-elevated focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="h-10 shrink-0 rounded-full bg-hive-honey px-4 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#1F170E]"
        >
          Send
        </button>
      </form>
      {text.length >= COUNTER_FROM && (
        <p
          className={`mt-1 text-right text-[11px] tabular-nums ${
            tooLong ? 'font-bold text-red-600' : 'text-hive-muted'
          }`}
        >
          {text.length}/{MAX_MESSAGE_LENGTH}
        </p>
      )}
    </div>
  );
}
