import { useEffect } from 'react';
import { imageFromClipboard, isBehindDialog } from '../utils/imageUpload.js';

export function useImagePaste(onFile, { enabled = true, insideDialog = false } = {}) {
  useEffect(() => {
    if (!enabled) return undefined;
    function handlePaste(event) {
      const file = imageFromClipboard(event.clipboardData);
      if (!file || (!insideDialog && isBehindDialog())) return;
      event.preventDefault();
      onFile(file);
    }
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [onFile, enabled, insideDialog]);
}
