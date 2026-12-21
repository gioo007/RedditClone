function timeOf(message) {
  const t = new Date(message.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// Ticks only move forward: sent → delivered → seen.
const RECEIPT_RANK = { sent: 1, delivered: 2, seen: 3 };

function laterReceipt(a, b) {
  return (RECEIPT_RANK[b] || 0) > (RECEIPT_RANK[a] || 0) ? b : a;
}

function compareMessages(a, b) {
  const diff = timeOf(a) - timeOf(b);
  if (diff !== 0) return diff;
  return String(a._id).localeCompare(String(b._id));
}

/**
 * Merge message lists without duplicates, oldest first.
 * - The same `_id` appears once (a message can arrive by REST and by socket).
 * - An optimistic message (`pending` / `failed`) is replaced by the real message with
 *   the same `clientId`, whichever of the two arrives first.
 */
export function mergeMessages(existing = [], incoming = []) {
  const byId = new Map();
  const realClientIds = new Set();

  for (const message of [...existing, ...incoming]) {
    const isOptimistic = Boolean(message.pending || message.failed);
    if (!isOptimistic && message.clientId) realClientIds.add(message.clientId);
    const shown = byId.get(message._id);
    // A late copy (e.g. the send response after a live "seen") must not undo ticks.
    const receipt = shown ? laterReceipt(shown.receipt, message.receipt) : message.receipt;
    byId.set(message._id, receipt === message.receipt ? message : { ...message, receipt });
  }

  const merged = [];
  for (const message of byId.values()) {
    const isOptimistic = Boolean(message.pending || message.failed);
    if (isOptimistic && realClientIds.has(message.clientId)) continue;
    merged.push(message);
  }
  return merged.sort(compareMessages);
}

/**
 * Fold the newest page of history (fetched again after a reconnect) into what is shown.
 * If the page is full (`nextCursor` set) and shares no message with the shown ones, more
 * messages arrived while offline than one page holds: merging would leave a silent hole,
 * so the page replaces the shown history (unsent messages are kept) and "load older"
 * continues from the page's own cursor.
 */
export function mergeLatestPage(existing = [], page = [], { nextCursor, olderCursor }) {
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

/**
 * Apply live tick updates (`chat:receipts`) to the shown messages; ticks never go back.
 * Returns the same list when nothing shown changes.
 */
export function applyReceipts(messages, receipts = []) {
  const next = new Map(receipts.map((r) => [r.messageId, r.receipt]));
  let changed = false;
  const result = messages.map((m) => {
    if (!next.has(m._id)) return m;
    const receipt = laterReceipt(m.receipt, next.get(m._id));
    if (receipt === m.receipt) return m;
    changed = true;
    return { ...m, receipt };
  });
  return changed ? result : messages;
}

/**
 * Show one message as deleted ("This message was deleted"): its text is dropped.
 * Returns the same list when that message isn't shown.
 */
export function markDeleted(messages, messageId) {
  if (!messages.some((m) => m._id === messageId)) return messages;
  return messages.map((m) => (m._id === messageId ? { ...m, body: '', deleted: true } : m));
}

/**
 * Idempotency key for one message: created once and reused for every retry of it.
 */
export function newClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
