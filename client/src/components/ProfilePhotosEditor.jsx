import { useProfilePhotos } from '../hooks/useProfilePhotos.js';
import HexAvatar from './HexAvatar.jsx';
import ImageDropOverlay from './ImageDropOverlay.jsx';
import ImageFileButton from './ImageFileButton.jsx';
import PastedPhotoDialog from './PastedPhotoDialog.jsx';
import PhotoStatus from './PhotoStatus.jsx';
import ProfileBanner from './ProfileBanner.jsx';

function PhotoActions({ photo, hasPhoto, name, label }) {
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ImageFileButton
          onFile={photo.pick}
          disabled={photo.busy}
          className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
        >
          {`Upload ${name}`}
        </ImageFileButton>
        {hasPhoto && (
          <button
            type="button"
            onClick={photo.remove}
            disabled={photo.busy}
            aria-label={`Remove ${name}`}
            className="rounded-full border border-hive-border px-4 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed disabled:opacity-50"
          >
            Remove
          </button>
        )}
      </div>
      <PhotoStatus photo={photo} name={label} />
    </>
  );
}

export default function ProfilePhotosEditor({ user }) {
  const photos = useProfilePhotos();

  return (
    <div className="space-y-5">
      <p className="text-xs text-hive-muted">
        Choose a photo, drag one here, or paste it with Ctrl+V. Photos save right away.
      </p>
      <div className="flex items-center gap-4">
        <HexAvatar name={user.displayName || user.username} src={user.avatarUrl} size="xl" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-hive-ink">Profile photo</p>
          <PhotoActions
            photo={photos.avatar}
            hasPhoto={Boolean(user.avatarUrl)}
            name="photo"
            label="Profile photo"
          />
        </div>
      </div>
      <div>
        <p className="text-sm font-bold text-hive-ink">Background</p>
        <ProfileBanner
          url={user.bannerUrl}
          className="mt-1.5 h-28 rounded-xl border border-hive-border"
        />
        <PhotoActions
          photo={photos.banner}
          hasPhoto={Boolean(user.bannerUrl)}
          name="background"
          label="Background"
        />
      </div>
      <PastedPhotoDialog photos={photos} />
      <ImageDropOverlay show={photos.dragging} />
    </div>
  );
}
