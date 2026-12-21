export default function PhotoStatus({ photo, name }) {
  if (photo.error) {
    return (
      <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
        {name}: {photo.error}
      </p>
    );
  }
  if (photo.busy) {
    return (
      <p role="status" className="mt-2 flex items-center gap-2 text-xs text-hive-muted">
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-hive-border border-t-hive-honey"
          aria-hidden="true"
        />
        {name}: saving…
      </p>
    );
  }
  if (photo.done) {
    return (
      <p role="status" className="mt-2 text-xs font-bold text-green-700 dark:text-green-400">
        ✓ {name} {photo.done}
      </p>
    );
  }
  return null;
}
