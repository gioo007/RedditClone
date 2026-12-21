function startOfDay(value) {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function startsNewDay(message, previous) {
  if (!previous) return true;
  return startOfDay(message.createdAt).getTime() !== startOfDay(previous.createdAt).getTime();
}

export function dayLabel(value, now = new Date(), locale = undefined) {
  const day = startOfDay(value);
  const today = startOfDay(now);
  const daysAgo = Math.round((today - day) / 86400000);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(day.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  });
}
