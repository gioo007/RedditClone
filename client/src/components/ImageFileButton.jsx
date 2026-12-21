import { useRef } from 'react';
import { CHAT_IMAGE_TYPES } from '../utils/chatImage.js';

export default function ImageFileButton({ onFile, children, ...buttonProps }) {
  const inputRef = useRef(null);

  function handleChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onFile(file);
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={CHAT_IMAGE_TYPES.join(',')}
        onChange={handleChange}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />
      <button type="button" onClick={() => inputRef.current?.click()} {...buttonProps}>
        {children}
      </button>
    </>
  );
}
