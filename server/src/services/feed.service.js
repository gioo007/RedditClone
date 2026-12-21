import { randomBytes } from 'node:crypto';
import { Membership, Post } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  AUTHOR_SELECT,
  COMMUNITY_SELECT,
  formatPostDto,
  listPaginatedPosts,
} from './post.service.js';
import { getUserVotesMap } from './vote.service.js';

const MAX_LIMIT = 50;
const CANDIDATE_POOL_SIZE = 150;
const JOINED_PER_RECOMMENDED = 2;

function parseRankedLimit(rawLimit) {
  const limit = rawLimit !== undefined ? Number(rawLimit) : 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw ApiError.badRequest('Invalid pagination limit', [
      { field: 'limit', message: `Limit must be an integer between 1 and ${MAX_LIMIT}` },
    ]);
  }
  return limit;
}

function encodeRankedCursor({ seed, offset, anchorMs }) {
  const payload = JSON.stringify({ m: 'ranked', s: String(seed), o: offset, t: anchorMs });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function decodeRankedCursor(cursor) {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(String(cursor), 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.m !== 'ranked' ||
      typeof parsed.s !== 'string' ||
      parsed.s.length === 0 ||
      parsed.s.length > 64 ||
      !Number.isInteger(parsed.o) ||
      parsed.o < 0 ||
      parsed.o > CANDIDATE_POOL_SIZE * 2 ||
      (parsed.t !== undefined && (!Number.isInteger(parsed.t) || parsed.t <= 0))
    ) {
      throw new Error('Invalid ranked cursor');
    }
    return { seed: parsed.s, offset: parsed.o, anchorMs: parsed.t ?? null };
  } catch {
    throw ApiError.badRequest('Invalid pagination cursor', [
      { field: 'cursor', message: 'Cursor token is malformed or expired' },
    ]);
  }
}

/**
 * Deterministic 32-bit FNV-1a hash mapped to [0, 1) for stable per-seed ranking jitter.
 */
export function seededUnit(id, seed) {
  const input = `${String(seed)}:${String(id)}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
}

/**
 * Simple popularity + recency score ("buzz") combining votes, comments, and time decay.
 */
export function computePopularityScore(post, nowMs = Date.now()) {
  const createdMs = new Date(post.createdAt || nowMs).getTime();
  const ageHours = Math.max(0, (nowMs - createdMs) / 3_600_000);
  const score = Number(post.score) || 0;
  const comments = Number(post.commentCount) || 0;
  const upvotes = Number(post.upvoteCount) || 0;

  const positiveEngagement = Math.max(0, score) * 2 + comments * 3 + Math.max(0, upvotes) * 0.5;
  const negativePenalty = score < 0 ? score * 1.5 : 0;
  const recencyDecay = 1 / Math.pow(ageHours + 6, 0.55);

  return (positiveEngagement + 1) * recencyDecay + negativePenalty;
}

function rankCandidates(posts, { seed, nowMs, mode }) {
  return [...posts]
    .map((post) => {
      const base = computePopularityScore(post, nowMs);
      const noise = seededUnit(post._id, seed);
      // Controlled jitter: keeps popular threads near the top while dynamically rotating order on reload.
      const rank =
        mode === 'popular'
          ? base * (0.65 + noise * 0.7) + noise * 0.35
          : base * (0.5 + noise * 1.0) + noise * 0.65;
      return { post, rank };
    })
    .sort((a, b) => b.rank - a.rank || String(b.post._id).localeCompare(String(a.post._id)))
    .map((entry) => entry.post);
}

function interleaveHomePools(joinedRanked, recommendedRanked) {
  if (joinedRanked.length === 0) {
    return recommendedRanked.map((post) => ({ post, isRecommended: true }));
  }
  if (recommendedRanked.length === 0) {
    return joinedRanked.map((post) => ({ post, isRecommended: false }));
  }

  const combined = [];
  let j = 0;
  let r = 0;

  while (j < joinedRanked.length || r < recommendedRanked.length) {
    for (let k = 0; k < JOINED_PER_RECOMMENDED && j < joinedRanked.length; k += 1) {
      combined.push({ post: joinedRanked[j], isRecommended: false });
      j += 1;
    }
    if (r < recommendedRanked.length) {
      combined.push({ post: recommendedRanked[r], isRecommended: true });
      r += 1;
    }
  }

  return combined;
}

async function fetchCandidatePool(filter) {
  const baseFilter = { ...filter, isDeleted: false, isRemoved: false };
  const half = Math.ceil(CANDIDATE_POOL_SIZE / 2);

  const [byPopularity, byRecency] = await Promise.all([
    Post.find(baseFilter)
      .sort({ score: -1, commentCount: -1, createdAt: -1 })
      .limit(half)
      .select('_id score upvoteCount commentCount createdAt community')
      .lean(),
    Post.find(baseFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(half)
      .select('_id score upvoteCount commentCount createdAt community')
      .lean(),
  ]);

  const seen = new Set();
  const merged = [];
  for (const doc of [...byPopularity, ...byRecency]) {
    const id = String(doc._id);
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(doc);
  }
  return merged;
}

async function hydrateRankedSlice(entries, { offset, limit, seed, anchorMs, viewerId }) {
  const pageEntries = entries.slice(offset, offset + limit);
  const hasMore = entries.length > offset + limit;
  const pageIds = pageEntries.map((entry) => entry.post._id);

  if (pageIds.length === 0) {
    return {
      data: [],
      pagination: { nextCursor: null, hasMore: false, limit },
    };
  }

  const [populatedDocs, votesMap] = await Promise.all([
    Post.find({ _id: { $in: pageIds }, isDeleted: false, isRemoved: false })
      .populate('author', AUTHOR_SELECT)
      .populate('community', COMMUNITY_SELECT)
      .lean(),
    viewerId
      ? getUserVotesMap({
          userId: viewerId,
          targetType: 'Post',
          targetIds: pageIds,
        })
      : Promise.resolve(new Map()),
  ]);

  const byId = new Map(populatedDocs.map((doc) => [String(doc._id), doc]));
  const data = [];
  for (const entry of pageEntries) {
    const doc = byId.get(String(entry.post._id));
    if (!doc) continue;
    const dto = formatPostDto(doc, votesMap.get(String(doc._id)) ?? 0);
    if (entry.isRecommended) {
      dto.isRecommended = true;
    }
    data.push(dto);
  }

  const nextCursor = hasMore
    ? encodeRankedCursor({ seed, offset: offset + pageEntries.length, anchorMs })
    : null;

  return {
    data,
    pagination: {
      nextCursor,
      hasMore,
      limit,
    },
  };
}

async function getDynamicPopularPosts({ cursor = null, limit = 20, viewerId = null, seed = null }) {
  const parsedLimit = parseRankedLimit(limit);
  const decoded = decodeRankedCursor(cursor);
  const activeSeed = decoded?.seed || seed || randomBytes(6).toString('hex');
  const offset = decoded?.offset || 0;
  const nowMs = decoded?.anchorMs || Date.now();

  const candidates = await fetchCandidatePool({});
  const ranked = rankCandidates(candidates, { seed: activeSeed, nowMs, mode: 'popular' }).map(
    (post) => ({ post, isRecommended: false })
  );

  return hydrateRankedSlice(ranked, {
    offset,
    limit: parsedLimit,
    seed: activeSeed,
    anchorMs: nowMs,
    viewerId,
  });
}

async function getDynamicHomeFeed({
  viewerId = null,
  cursor = null,
  limit = 20,
  seed = null,
} = {}) {
  const parsedLimit = parseRankedLimit(limit);
  const decoded = decodeRankedCursor(cursor);
  const activeSeed = decoded?.seed || seed || randomBytes(6).toString('hex');
  const offset = decoded?.offset || 0;
  const nowMs = decoded?.anchorMs || Date.now();

  if (!viewerId) {
    const candidates = await fetchCandidatePool({});
    const ranked = rankCandidates(candidates, { seed: activeSeed, nowMs, mode: 'best' }).map(
      (post) => ({ post, isRecommended: false })
    );
    return hydrateRankedSlice(ranked, {
      offset,
      limit: parsedLimit,
      seed: activeSeed,
      anchorMs: nowMs,
      viewerId: null,
    });
  }

  const memberships = await Membership.find({ user: viewerId }).select('community').lean();
  const communityIds = memberships.map((m) => m.community);

  if (communityIds.length === 0) {
    const candidates = await fetchCandidatePool({});
    const ranked = rankCandidates(candidates, { seed: activeSeed, nowMs, mode: 'best' }).map(
      (post) => ({ post, isRecommended: true })
    );
    return hydrateRankedSlice(ranked, {
      offset,
      limit: parsedLimit,
      seed: activeSeed,
      anchorMs: nowMs,
      viewerId,
    });
  }

  const [joinedPool, recommendedPool] = await Promise.all([
    fetchCandidatePool({ community: { $in: communityIds } }),
    fetchCandidatePool({ community: { $nin: communityIds } }),
  ]);

  const joinedRanked = rankCandidates(joinedPool, { seed: activeSeed, nowMs, mode: 'best' });
  const recommendedRanked = rankCandidates(recommendedPool, {
    seed: `${activeSeed}:rec`,
    nowMs,
    mode: 'popular',
  });

  const blended = interleaveHomePools(joinedRanked, recommendedRanked);
  return hydrateRankedSlice(blended, {
    offset,
    limit: parsedLimit,
    seed: activeSeed,
    anchorMs: nowMs,
    viewerId,
  });
}

export async function getGlobalPosts({
  sort = 'new',
  cursor = null,
  limit = 20,
  viewerId = null,
  seed = null,
} = {}) {
  if (sort === 'popular' || sort === 'best') {
    return getDynamicPopularPosts({ cursor, limit, viewerId, seed });
  }

  return listPaginatedPosts({
    filter: {},
    sort,
    cursor,
    limit,
    viewerId,
  });
}

export async function getHomeFeed({
  viewerId = null,
  sort = 'new',
  cursor = null,
  limit = 20,
  seed = null,
} = {}) {
  if (sort === 'best') {
    return getDynamicHomeFeed({ viewerId, cursor, limit, seed });
  }

  if (sort === 'popular') {
    return getDynamicPopularPosts({ cursor, limit, viewerId, seed });
  }

  if (!viewerId) {
    return getGlobalPosts({ sort, cursor, limit, viewerId: null });
  }

  const memberships = await Membership.find({ user: viewerId }).select('community').lean();
  const communityIds = memberships.map((m) => m.community);

  if (communityIds.length === 0) {
    return getGlobalPosts({ sort, cursor, limit, viewerId });
  }

  return listPaginatedPosts({
    filter: { community: { $in: communityIds } },
    sort,
    cursor,
    limit,
    viewerId,
  });
}
