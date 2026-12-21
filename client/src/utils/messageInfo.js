export function formatInfoTime(value) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function sentRows(info, format = formatInfoTime) {
  const rows = [{ label: 'Sent', value: format(info.sentAt), done: true }];
  if (info.editedAt) rows.push({ label: 'Edited', value: format(info.editedAt), done: true });
  return rows;
}

export function messageInfoRows(info, format = formatInfoTime) {
  const [sent, ...edited] = sentRows(info, format);
  return [
    sent,
    {
      label: 'Delivered',
      value: info.deliveredAt ? format(info.deliveredAt) : 'Not delivered yet',
      done: Boolean(info.deliveredAt),
    },
    {
      label: 'Seen',
      value: info.readAt ? format(info.readAt) : 'Not seen yet',
      done: Boolean(info.readAt),
    },
    ...edited,
  ];
}

export function groupInfoSections(recipients = [], format = formatInfoTime) {
  const sections = [
    { id: 'seen', label: 'Seen', people: [] },
    { id: 'delivered', label: 'Delivered', people: [] },
    { id: 'waiting', label: 'Not delivered yet', people: [] },
  ];
  const [seen, delivered, waiting] = sections;
  for (const { user, deliveredAt, readAt } of recipients) {
    if (!user) continue;
    const lines = [];
    if (readAt) lines.push({ label: 'Seen', value: format(readAt) });
    if (deliveredAt) lines.push({ label: 'Delivered', value: format(deliveredAt) });
    const section = readAt ? seen : deliveredAt ? delivered : waiting;
    section.people.push({ user, lines });
  }
  return sections.filter((section) => section.people.length > 0);
}
