import { useEffect, useRef, useState } from 'react';
import {
  CHAT_IMAGE_TYPES,
  checkImageFile,
  imageSrc,
  prepareChatImage,
} from '../../utils/chatImage.js';
import { CloseIcon } from '../Icons.jsx';

const MAX_MESSAGE_LENGTH = 2000;
const COUNTER_FROM = 1800;

export default function MessageComposer({
  onSend,
  onTyping,
  disabled = false,
  placeholder,
  hint,
  allowImages = false,
  replyingTo = null,
  replyAuthorLabel = '',
  onCancelReply,
}) {
  const [text, setText] = useState('');
  const [picture, setPicture] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [imageError, setImageError] = useState('');
  const fileRef = useRef(null);
  const textRef = useRef(null);
  const trimmed = text.trim();
  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const canSend = !disabled && !preparing && (trimmed.length > 0 || Boolean(picture)) && !tooLong;

  useEffect(() => {
    if (replyingTo) {
      textRef.current?.focus();
    }
  }, [replyingTo]);

  function submit() {
    if (!canSend) return;
    const result = onSend(trimmed, picture);
    setText('');
    setPicture(null);
    setImageError('');
    Promise.resolve(result).then((sent) => {
      if (sent === false) setText((current) => current || trimmed);
    });
  }

  async function choosePicture(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = checkImageFile(file);
    setImageError(problem || '');
    if (problem) return;
    setPreparing(true);
    try {
      setPicture(await prepareChatImage(file));
      textRef.current?.focus();
    } catch {
      setImageError('This image couldn’t be opened. Try another one.');
    } finally {
      setPreparing(false);
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && replyingTo) {
      event.preventDefault();
      onCancelReply?.();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="border-t border-hive-border bg-hive-surface px-3 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] pt-2.5 sm:p-3">
      {replyingTo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-hive-border bg-hive-recessed/70 px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-bold text-hive-honey">
              Replying to {replyAuthorLabel || 'message'}
            </p>
            <p className="truncate text-hive-secondary">
              {replyingTo.deleted
                ? 'Deleted message'
                : replyingTo.body || (replyingTo.image ? 'Photo' : 'Message')}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-hive-muted transition hover:bg-hive-border/60 hover:text-hive-ink"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {hint && <p className="mb-2 text-xs font-semibold text-hive-muted">{hint}</p>}
      {imageError && (
        <p role="alert" className="mb-2 text-xs font-semibold text-red-600">
          {imageError}
        </p>
      )}
      {preparing && <p className="mb-2 text-xs text-hive-muted">Preparing image…</p>}
      {picture && !preparing && (
        <div className="relative mb-2 inline-block">
          <img
            src={imageSrc(picture)}
            alt="Selected"
            className="h-24 max-w-[200px] rounded-xl border border-hive-border object-cover"
          />
          <button
            type="button"
            onClick={() => setPicture(null)}
            aria-label="Remove image"
            className="absolute -right-2 -top-2 h-6 w-6 rounded-full border border-hive-border bg-hive-elevated text-xs font-bold text-hive-ink hover:bg-hive-recessed"
          >
            ✕
          </button>
        </div>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {allowImages && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={CHAT_IMAGE_TYPES.join(',')}
              onChange={choosePicture}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              disabled={disabled || preparing}
              onClick={() => fileRef.current?.click()}
              aria-label="Add an image"
              title="Add an image"
              className="h-10 w-10 shrink-0 rounded-full text-lg transition active:scale-95 hover:bg-hive-recessed disabled:cursor-not-allowed disabled:opacity-50"
            >
              📎
            </button>
          </>
        )}
        <label htmlFor="chat-composer" className="sr-only">
          Message
        </label>
        <textarea
          ref={textRef}
          id="chat-composer"
          rows={1}
          enterKeyHint="send"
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
          className="h-10 shrink-0 rounded-full bg-hive-honey px-4 text-xs font-bold text-[#FFFDF8] transition active:scale-95 hover:bg-hive-honeyHover disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#1F170E]"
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
