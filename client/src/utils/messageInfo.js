export function formatInfoTime(value) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function messageInfoRows(info, format = formatInfoTime) {
  const rows = [
    { label: 'Sent', value: format(info.sentAt), done: true },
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
  ];
  if (info.editedAt) rows.push({ label: 'Edited', value: format(info.editedAt), done: true });
  return rows;
}

function recipientValue({ readAt, deliveredAt }, format) {
  if (readAt) return `Seen ${format(readAt)}`;
  if (deliveredAt) return `Delivered ${format(deliveredAt)}`;
  return 'Not delivered yet';
}

export function groupInfoRows(info, format = formatInfoTime) {
  const rows = [
    { label: 'Sent', value: format(info.sentAt), done: true },
    ...info.recipients.map((recipient) => ({
      label: `u/${recipient.user.username}`,
      value: recipientValue(recipient, format),
      done: Boolean(recipient.readAt),
    })),
  ];
  if (info.editedAt) rows.push({ label: 'Edited', value: format(info.editedAt), done: true });
  return rows;
}
