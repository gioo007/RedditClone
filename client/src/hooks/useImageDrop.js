import { useEffect, useRef, useState } from 'react';
import { fileFromDrop, isBehindDialog } from '../utils/imageUpload.js';

export function useImageDrop(onFile, { enabled = true, insideDialog = false } = {}) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(null);
  const fromPage = useRef(false);

  useEffect(() => {
    latest.current = { onFile, enabled, insideDialog };
  });

  useEffect(() => {
    const hasFile = (event) =>
      !fromPage.current && Array.from(event.dataTransfer?.types || []).includes('Files');
    const accepts = () =>
      latest.current.enabled && (latest.current.insideDialog || !isBehindDialog());

    function handleDragStart() {
      fromPage.current = true;
    }
    function handleDragEnd() {
      fromPage.current = false;
      setDragging(false);
    }
    function handleDragOver(event) {
      if (!hasFile(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = accepts() ? 'copy' : 'none';
      setDragging(accepts());
    }
    function handleDragLeave(event) {
      if (!event.relatedTarget) setDragging(false);
    }
    function handleDrop(event) {
      setDragging(false);
      if (!hasFile(event)) return;
      event.preventDefault();
      const file = fileFromDrop(event.dataTransfer);
      if (file && accepts()) latest.current.onFile(file);
    }

    const listeners = {
      dragstart: handleDragStart,
      dragend: handleDragEnd,
      dragover: handleDragOver,
      dragleave: handleDragLeave,
      drop: handleDrop,
    };
    Object.entries(listeners).forEach(([name, fn]) => document.addEventListener(name, fn));
    return () =>
      Object.entries(listeners).forEach(([name, fn]) => document.removeEventListener(name, fn));
  }, []);

  return dragging;
}
