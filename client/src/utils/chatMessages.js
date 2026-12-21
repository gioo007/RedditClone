export const CHAT_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍', '🔥'];

function timeOf(message) {
  const t = new Date(message.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
}

const RECEIPT_RANK = { sent: 1, delivered: 2, seen: 3 };

function laterReceipt(a, b) {
  return (RECEIPT_RANK[b] || 0) > (RECEIPT_RANK[a] || 0) ? b : a;
}

function latestReceipt(shown, incoming) {
  const receipt = laterReceipt(shown.receipt, incoming.receipt);
  const { seenCount, recipientCount } = incoming;
  if (recipientCount === undefined) return { receipt };
  const sameAudience = shown.recipientCount === recipientCount;
  return {
    receipt,
    seenCount: sameAudience ? Math.max(shown.seenCount, seenCount) : seenCount,
    recipientCount,
  };
}

function compareMessages(a, b) {
  const diff = timeOf(a) - timeOf(b);
  if (diff !== 0) return diff;
  return String(a._id).localeCompare(String(b._id));
}

function differs(message, changes) {
  return Object.keys(changes).some((key) => message[key] !== changes[key]);
}

export function mergeMessages(existing = [], incoming = []) {
  const byId = new Map();
  const realClientIds = new Set();

  for (const message of [...existing, ...incoming]) {
    const isOptimistic = Boolean(message.pending || message.failed);
    if (!isOptimistic && message.clientId) realClientIds.add(message.clientId);
    const shown = byId.get(message._id);
    const changes = shown?.receipt ? latestReceipt(shown, message) : {};
    byId.set(message._id, differs(message, changes) ? { ...message, ...changes } : message);
  }

  const merged = [];
  const editedBodies = new Map();
  for (const message of byId.values()) {
    const isOptimistic = Boolean(message.pending || message.failed);
    if (isOptimistic && realClientIds.has(message.clientId)) continue;
    if (!message.deleted && (message.editedAt || message.edited)) {
      editedBodies.set(String(message._id), message.body);
    }
    merged.push(message);
  }
  const synced =
    editedBodies.size === 0
      ? merged
      : merged.map((message) => {
          const replyId = message.replyTo?._id ? String(message.replyTo._id) : null;
          if (!replyId || !editedBodies.has(replyId) || message.replyTo.deleted) return message;
          const nextBody = editedBodies.get(replyId);
          if (message.replyTo.body === nextBody) return message;
          return { ...message, replyTo: { ...message.replyTo, body: nextBody } };
        });
  return synced.sort(compareMessages);
}

export function mergeLatestPage(
  existing = [],
  page = [],
  { nextCursor, olderCursor, firstPage = false }
) {
  if (firstPage) return { messages: mergeMessages(existing, page), olderCursor: nextCursor };
  const isOptimistic = (m) => Boolean(m.pending || m.failed);
  const shownIds = new Set(existing.filter((m) => !isOptimistic(m)).map((m) => m._id));
  const overlaps = page.some((m) => shownIds.has(m._id));

  if (!nextCursor || overlaps) {
    return { messages: mergeMessages(existing, page), olderCursor };
  }
  return {
    messages: mergeMessages(existing.filter(isOptimistic), page),
    olderCursor: nextCursor,
  };
}

export function applyReceipts(messages, receipts = []) {
  const next = new Map(receipts.map((r) => [r.messageId, r]));
  let changed = false;
  const result = messages.map((m) => {
    if (!next.has(m._id)) return m;
    const changes = latestReceipt(m, next.get(m._id));
    if (!differs(m, changes)) return m;
    changed = true;
    return { ...m, ...changes };
  });
  return changed ? result : messages;
}

export function markDeleted(messages, messageId) {
  const targetId = String(messageId);
  const affectsAny = messages.some(
    (m) => String(m._id) === targetId || String(m.replyTo?._id || '') === targetId
  );
  if (!affectsAny) return messages;
  return messages.map((m) => {
    if (String(m._id) === targetId) {
      return { ...m, body: '', image: null, deleted: true, reactions: [] };
    }
    if (m.replyTo && String(m.replyTo._id) === targetId) {
      return {
        ...m,
        replyTo: { ...m.replyTo, body: '', image: false, deleted: true },
      };
    }
    return m;
  });
}

export function groupReactions(reactions = [], meId = '') {
  if (!Array.isArray(reactions) || reactions.length === 0) return [];
  const viewer = String(meId || '');
  const grouped = new Map();
  for (const item of reactions) {
    if (!item?.emoji) continue;
    const entry = grouped.get(item.emoji) || {
      emoji: item.emoji,
      count: 0,
      reactedByMe: false,
    };
    entry.count += 1;
    if (viewer && String(item.user) === viewer) {
      entry.reactedByMe = true;
    }
    grouped.set(item.emoji, entry);
  }
  return Array.from(grouped.values());
}

export function applyOptimisticReaction(messages, messageId, userId, emoji) {
  const targetId = String(messageId);
  const actorId = String(userId || '');
  if (!actorId) return messages;
  let changed = false;
  const next = messages.map((m) => {
    if (String(m._id) !== targetId) return m;
    changed = true;
    const current = Array.isArray(m.reactions) ? m.reactions : [];
    const existing = current.find((r) => String(r.user) === actorId);
    const shouldRemove = emoji === null || (existing && existing.emoji === emoji);
    const filtered = current.filter((r) => String(r.user) !== actorId);
    const reactions = shouldRemove ? filtered : [...filtered, { user: actorId, emoji }];
    return { ...m, reactions };
  });
  return changed ? next : messages;
}

export function newClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
