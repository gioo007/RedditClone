import { useEffect, useState } from 'react';
import { useHive } from '../context/HiveContext.jsx';
import { prepareAvatarImage, prepareBannerImage } from '../utils/imageUpload.js';
import { checkImageFile } from '../utils/chatImage.js';
import { useImageDrop } from './useImageDrop.js';
import { useImagePaste } from './useImagePaste.js';
import { useImagePicker } from './useImagePicker.js';

const DONE_VISIBLE_MS = 5000;

function useProfilePhoto(kind, prepare) {
  const { updateProfilePhoto } = useHive();
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setDone(''), DONE_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [done]);

  const { pick, preparing, error, setError } = useImagePicker({ prepare, onReady: save });

  async function save(picture) {
    setSaving(true);
    setError('');
    setDone('');
    try {
      await updateProfilePhoto(kind, picture);
      setDone(picture ? 'uploaded' : 'removed');
    } catch (err) {
      setError(err.message || 'Could not save your photo. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return { pick, remove: () => save(null), busy: saving || preparing, done, error };
}

export function useProfilePhotos({ enabled = true } = {}) {
  const avatar = useProfilePhoto('avatar', prepareAvatarImage);
  const banner = useProfilePhoto('banner', prepareBannerImage);
  const [incomingFile, setIncomingFile] = useState(null);

  function receive(file) {
    if (checkImageFile(file)) avatar.pick(file);
    else setIncomingFile(file);
  }

  useImagePaste(receive, { enabled });
  const dragging = useImageDrop(receive, { enabled });

  return {
    avatar,
    banner,
    dragging,
    incomingFile,
    clearIncoming: () => setIncomingFile(null),
  };
}
