import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../../api/index.js';
import { chatImageCache, fitWithin, imageKey, imageSrc } from '../../utils/chatImage.js';

const MAX_WIDTH = 260;
const MAX_HEIGHT = 320;

function Lightbox({ src, alt, onClose }) {
  useEffect(() => {
    function handleKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    >
      <img src={src} alt={alt} className="max-h-full max-w-full rounded-lg object-contain" />
      <button
        type="button"
        autoFocus
        onClick={onClose}
        aria-label="Close image"
        className="absolute right-4 top-4 rounded-full bg-black/60 px-3 py-1.5 text-sm font-bold text-white hover:bg-black"
      >
        ✕
      </button>
    </div>,
    document.body
  );
}

export default function ChatImage({ message }) {
  const boxRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { _id: messageId, conversation: conversationId } = message;
  const key = imageKey(message);
  const size = fitWithin(message.image.width, message.image.height, MAX_WIDTH, MAX_HEIGHT);
  const alt = message.body || 'Photo';

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    setFailed(false);
    chatImageCache
      .load(key, async () => imageSrc((await api.chat.image(conversationId, messageId)).data))
      .then((loaded) => {
        if (active) setSrc(loaded);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, attempt, key, conversationId, messageId]);

  return (
    <div
      ref={boxRef}
      style={{ width: size.width, aspectRatio: `${size.width} / ${size.height}` }}
      className="min-h-[48px] min-w-[96px] max-w-full overflow-hidden rounded-xl bg-hive-recessed"
    >
      {src ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open image"
          className="block h-full w-full"
        >
          <img src={src} alt={alt} className="h-full w-full object-contain" />
        </button>
      ) : (
        <div className="flex h-full min-h-[48px] items-center justify-center text-xs text-hive-muted">
          {failed ? (
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="font-bold text-hive-honey hover:underline"
            >
              Load again
            </button>
          ) : (
            'Loading…'
          )}
        </div>
      )}
      {open && <Lightbox src={src} alt={alt} onClose={close} />}
    </div>
  );
}
