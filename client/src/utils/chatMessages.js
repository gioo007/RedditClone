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
  for (const message of byId.values()) {
    const isOptimistic = Boolean(message.pending || message.failed);
    if (isOptimistic && realClientIds.has(message.clientId)) continue;
    merged.push(message);
  }
  return merged.sort(compareMessages);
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
  if (!messages.some((m) => m._id === messageId)) return messages;
  return messages.map((m) => (m._id === messageId ? { ...m, body: '', deleted: true } : m));
}

export function newClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
