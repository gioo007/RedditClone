import { startsNewDay } from './chatDays.js';

export function isGroup(conversation) {
  return conversation?.type === 'group';
}

export function conversationTitle(conversation) {
  if (isGroup(conversation)) return conversation.name;
  return `u/${conversation?.otherUser?.username || 'unknown'}`;
}

export function memberCountText(count) {
  return `${count} ${count === 1 ? 'member' : 'members'}`;
}

export function peopleQuery(text) {
  return text
    .trim()
    .replace(/^(\/?u\/|@)/i, '')
    .toLowerCase();
}

export function rankPeople(users, query, hiddenIds) {
  const hidden = new Set(hiddenIds);
  const rank = ({ username }) => {
    if (username.startsWith(query)) return 0;
    return username.includes(query) ? 1 : 2;
  };
  return users
    .filter((user) => !hidden.has(user._id))
    .sort((a, b) => rank(a) - rank(b) || a.username.localeCompare(b.username));
}

export function typingText(usernames) {
  if (usernames.length === 0) return '';
  if (usernames.length === 1) return `u/${usernames[0]} is typing…`;
  if (usernames.length === 2) return `u/${usernames[0]} and u/${usernames[1]} are typing…`;
  return 'Several people are typing…';
}

export function showsSender(message, previous, meId) {
  if (message.sender === meId) return false;
  return !previous || previous.sender !== message.sender || startsNewDay(message, previous);
}

export function seenByText({ seenCount = 0, recipientCount = 0 }) {
  if (seenCount === 0 || seenCount >= recipientCount) return '';
  return `Seen by ${seenCount} of ${recipientCount}`;
}

export function groupChanges(group, { name, usernames }) {
  const members = (group.members || []).filter(Boolean);
  const invited = (group.invited || []).filter(Boolean);
  const present = new Set([...members, ...invited].map((user) => user.username));
  return {
    rename: group.name !== name,
    invite: usernames.filter((username) => !present.has(username)),
    cancel: invited.filter((user) => !usernames.includes(user.username)),
  };
}

export function groupErrorText(err, tooFastText) {
  if (err?.statusCode === 429) return tooFastText;
  if ([400, 403, 404].includes(err?.statusCode)) return err.details?.[0]?.message || err.message;
  return 'Something went wrong. Please try again.';
}
