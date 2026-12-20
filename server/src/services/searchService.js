import mongoose from 'mongoose';
import { Community, Membership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeCursor, encodeCursor } from '../utils/pagination.js';

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildDescendingCursorFilter(sortField, decodedCursor, isDate = false) {
  if (!decodedCursor) return {};
  const numericValue = Number(decodedCursor.v);
  if (!Number.isFinite(numericValue)) {
    throw ApiError.badRequest('Invalid pagination cursor', [
      { field: 'cursor', message: 'Cursor sort value is invalid' },
    ]);
  }
  const primaryValue = isDate ? new Date(numericValue) : numericValue;
  const cursorObjectId = new mongoose.Types.ObjectId(decodedCursor.id);

  return {
    $or: [
      { [sortField]: { $lt: primaryValue } },
      { [sortField]: primaryValue, _id: { $lt: cursorObjectId } },
    ],
  };
}

async function queryCommunities({ regex, limit, decodedCursor, userId }) {
  const baseFilter = {
    $or: [{ nameLower: regex }, { title: regex }, { description: regex }],
  };
  const cursorFilter = buildDescendingCursorFilter('memberCount', decodedCursor, false);
  const filter = Object.keys(cursorFilter).length > 0 ? { $and: [baseFilter, cursorFilter] } : baseFilter;

  const docs = await Community.find(filter)
    .sort({ memberCount: -1, _id: -1 })
    .limit(limit + 1)
    .select('_id name title description iconUrl memberCount')
    .lean();

  const hasMore = docs.length > limit;
  const slice = hasMore ? docs.slice(0, limit) : docs;

  let memberSet = new Set();
  if (userId && slice.length > 0) {
    const memberships = await Membership.find({
      user: userId,
      community: { $in: slice.map((c) => c._id) },
    })
      .select('community')
      .lean();
    memberSet = new Set(memberships.map((m) => String(m.community)));
  }

  const items = slice.map((c) => ({
    _id: String(c._id),
    name: c.name,
    title: c.title || c.name,
    description: c.description || '',
    iconUrl: c.iconUrl || '',
    memberCount: c.memberCount ?? 0,
    isMember: memberSet.has(String(c._id)),
  }));

  const nextCursor =
    hasMore && slice.length > 0
      ? encodeCursor({ value: slice[slice.length - 1].memberCount ?? 0, id: slice[slice.length - 1]._id })
      : null;

  return { items, hasMore, nextCursor };
}

async function queryUsers({ regex, limit, decodedCursor }) {
  const baseFilter = {
    $or: [{ username: regex }, { displayName: regex }],
  };
  const cursorFilter = buildDescendingCursorFilter('createdAt', decodedCursor, true);
  const filter = Object.keys(cursorFilter).length > 0 ? { $and: [baseFilter, cursorFilter] } : baseFilter;

  const docs = await User.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select('_id username displayName avatarUrl createdAt')
    .lean();

  const hasMore = docs.length > limit;
  const slice = hasMore ? docs.slice(0, limit) : docs;

  const items = slice.map((u) => ({
    _id: String(u._id),
    username: u.username,
    displayName: u.displayName || '',
    avatarUrl: u.avatarUrl || '',
  }));

  const nextCursor =
    hasMore && slice.length > 0
      ? encodeCursor({ value: slice[slice.length - 1].createdAt, id: slice[slice.length - 1]._id })
      : null;

  return { items, hasMore, nextCursor };
}

export async function searchEntities({ q, type = 'all', cursor = null, limit = 20, userId = null }) {
  const decodedCursor = cursor ? decodeCursor(cursor) : null;
  const regex = new RegExp(escapeRegex(q), 'i');

  if (type === 'communities') {
    const result = await queryCommunities({ regex, limit, decodedCursor, userId });
    return {
      data: { communities: result.items, users: [] },
      pagination: { nextCursor: result.nextCursor, hasMore: result.hasMore, limit },
    };
  }

  if (type === 'users') {
    const result = await queryUsers({ regex, limit, decodedCursor });
    return {
      data: { communities: [], users: result.items },
      pagination: { nextCursor: result.nextCursor, hasMore: result.hasMore, limit },
    };
  }

  const [communitiesResult, usersResult] = await Promise.all([
    queryCommunities({ regex, limit, decodedCursor: null, userId }),
    queryUsers({ regex, limit, decodedCursor: null }),
  ]);

  return {
    data: {
      communities: communitiesResult.items,
      users: usersResult.items,
    },
    pagination: {
      nextCursor: null,
      hasMore: false,
      limit,
    },
  };
}
