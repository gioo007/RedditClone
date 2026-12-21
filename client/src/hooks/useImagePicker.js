import { useRef, useState } from 'react';
import { checkImageFile, prepareChatImage } from '../utils/chatImage.js';

export function useImagePicker({ onReady, prepare = prepareChatImage }) {
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  async function pick(file) {
    if (!file || busyRef.current) return;
    const problem = checkImageFile(file);
    setError(problem || '');
    if (problem) return;
    busyRef.current = true;
    setPreparing(true);
    try {
      onReady(await prepare(file));
    } catch {
      setError('This image couldn’t be opened. Try another one.');
    } finally {
      busyRef.current = false;
      setPreparing(false);
    }
  }

  return { pick, preparing, error, setError };
}
