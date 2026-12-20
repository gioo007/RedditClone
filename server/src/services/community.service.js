import { Community, Membership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  buildCursorSortAndFilter,
  encodeCursor,
  parsePaginationParams,
} from '../utils/pagination.js';
import { listPaginatedPosts } from './post.service.js';

const USER_SUMMARY_SELECT = '_id username displayName avatarUrl';
const DUPLICATE_KEY_ERROR = 11000;

function formatUserSummary(userDoc) {
  if (userDoc && typeof userDoc === 'object' && '_id' in userDoc) {
    return {
      _id: String(userDoc._id),
      username: userDoc.username,
      displayName: userDoc.displayName ?? '',
      avatarUrl: userDoc.avatarUrl ?? '',
    };
  }

  return {
    _id: String(userDoc),
    username: '[unknown]',
    displayName: '',
    avatarUrl: '',
  };
}

function isUserModerator(community, userId) {
  if (!userId || !community) return false;
  const uid = String(userId);

  if (String(community.creator?._id || community.creator) === uid) {
    return true;
  }

  return Array.isArray(community.moderators)
    ? community.moderators.some((mod) => String(mod?._id || mod) === uid)
    : false;
}

export function formatCommunitySummaryDto(communityDoc, isMember = false) {
  const raw = typeof communityDoc.toObject === 'function' ? communityDoc.toObject() : communityDoc;

  return {
    _id: String(raw._id),
    name: raw.name,
    title: raw.title || raw.name,
    description: raw.description ?? '',
    iconUrl: raw.iconUrl ?? '',
    memberCount: raw.memberCount ?? 0,
    isMember: Boolean(isMember),
  };
}

export function formatCommunityDetailDto(
  communityDoc,
  { isMember = false, isModerator = false } = {}
) {
  const raw = typeof communityDoc.toObject === 'function' ? communityDoc.toObject() : communityDoc;

  return {
    ...formatCommunitySummaryDto(raw, isMember),
    bannerUrl: raw.bannerUrl ?? '',
    rules: Array.isArray(raw.rules)
      ? raw.rules.map((rule) => ({
          title: rule.title,
          description: rule.description ?? '',
        }))
      : [],
    creator: formatUserSummary(raw.creator),
    moderators: Array.isArray(raw.moderators) ? raw.moderators.map(formatUserSummary) : [],
    postCount: raw.postCount ?? 0,
    isModerator: Boolean(isModerator),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export async function findCommunityDocumentByName(name) {
  const community = await Community.findOne({ nameLower: name.toLowerCase() });
  if (!community) {
    throw ApiError.notFound(`Community r/${name} not found`);
  }
  return community;
}

export async function listCommunities({
  sort = 'members',
  memberOnly = false,
  cursor = null,
  limit = 20,
  viewerId = null,
} = {}) {
  const { limit: parsedLimit, cursor: decodedCursor } = parsePaginationParams({ cursor, limit });
  const { sortSpec, cursorFilter, sortField } = buildCursorSortAndFilter({
    sort,
    cursor: decodedCursor,
  });

  const baseFilter = {};

  if (memberOnly) {
    if (!viewerId) {
      return {
        data: [],
        pagination: {
          nextCursor: null,
          hasMore: false,
          limit: parsedLimit,
        },
      };
    }

    const memberships = await Membership.find({ user: viewerId }).select('community').lean();
    const joinedIds = memberships.map((m) => m.community);

    if (joinedIds.length === 0) {
      return {
        data: [],
        pagination: {
          nextCursor: null,
          hasMore: false,
          limit: parsedLimit,
        },
      };
    }

    baseFilter._id = { $in: joinedIds };
  }

  const docs = await Community.find({
    ...baseFilter,
    ...cursorFilter,
  })
    .sort(sortSpec)
    .limit(parsedLimit + 1)
    .lean();

  const hasMore = docs.length > parsedLimit;
  const items = docs.slice(0, parsedLimit);

  let joinedIdSet = new Set();
  if (viewerId && items.length > 0) {
    if (memberOnly) {
      joinedIdSet = new Set(items.map((doc) => String(doc._id)));
    } else {
      const memberships = await Membership.find({
        user: viewerId,
        community: { $in: items.map((doc) => doc._id) },
      })
        .select('community')
        .lean();
      joinedIdSet = new Set(memberships.map((m) => String(m.community)));
    }
  }

  const data = items.map((doc) => formatCommunitySummaryDto(doc, joinedIdSet.has(String(doc._id))));

  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor({ value: last[sortField], id: last._id }) : null;

  return {
    data,
    pagination: {
      nextCursor,
      hasMore,
      limit: parsedLimit,
    },
  };
}

export async function createCommunity({
  creatorId,
  name,
  title,
  description = '',
  iconUrl = '',
  bannerUrl = '',
  rules = [],
}) {
  const nameLower = name.toLowerCase();
  const existing = await Community.exists({ nameLower });
  if (existing) {
    throw ApiError.conflict(`Community r/${name} already exists`, [
      { field: 'name', message: 'A community with this name already exists' },
    ]);
  }

  let community;
  try {
    community = await Community.create({
      name,
      nameLower,
      title: title || name,
      description,
      iconUrl,
      bannerUrl,
      rules,
      creator: creatorId,
      moderators: [creatorId],
      memberCount: 1,
      postCount: 0,
    });
  } catch (err) {
    if (err && err.code === DUPLICATE_KEY_ERROR) {
      throw ApiError.conflict(`Community r/${name} already exists`, [
        { field: 'name', message: 'A community with this name already exists' },
      ]);
    }
    throw err;
  }

  try {
    await Membership.create({
      user: creatorId,
      community: community._id,
      role: 'moderator',
    });
  } catch (err) {
    await Community.deleteOne({ _id: community._id });
    throw err;
  }

  await community.populate([
    { path: 'creator', select: USER_SUMMARY_SELECT },
    { path: 'moderators', select: USER_SUMMARY_SELECT },
  ]);

  return formatCommunityDetailDto(community, {
    isMember: true,
    isModerator: true,
  });
}

export async function getCommunityByName({ name, viewerId = null }) {
  const community = await Community.findOne({ nameLower: name.toLowerCase() })
    .populate('creator', USER_SUMMARY_SELECT)
    .populate('moderators', USER_SUMMARY_SELECT)
    .lean();

  if (!community) {
    throw ApiError.notFound(`Community r/${name} not found`);
  }

  let isMember = false;
  if (viewerId) {
    isMember = Boolean(
      await Membership.exists({
        user: viewerId,
        community: community._id,
      })
    );
  }

  return formatCommunityDetailDto(community, {
    isMember,
    isModerator: isUserModerator(community, viewerId),
  });
}

export async function updateCommunity({ community, updates = {}, viewerId }) {
  if (updates.title !== undefined) {
    community.title = updates.title;
  }
  if (updates.description !== undefined) {
    community.description = updates.description;
  }
  if (updates.iconUrl !== undefined) {
    community.iconUrl = updates.iconUrl;
  }
  if (updates.bannerUrl !== undefined) {
    community.bannerUrl = updates.bannerUrl;
  }
  if (updates.rules !== undefined) {
    community.rules = updates.rules;
  }

  await community.save();
  await community.populate([
    { path: 'creator', select: USER_SUMMARY_SELECT },
    { path: 'moderators', select: USER_SUMMARY_SELECT },
  ]);

  const isMember = Boolean(
    await Membership.exists({
      user: viewerId,
      community: community._id,
    })
  );

  return formatCommunityDetailDto(community, {
    isMember,
    isModerator: isUserModerator(community, viewerId),
  });
}

export async function joinCommunity({ name, userId }) {
  const community = await Community.findOne({ nameLower: name.toLowerCase() }).select(
    '_id name memberCount'
  );
  if (!community) {
    throw ApiError.notFound(`Community r/${name} not found`);
  }

  let createdMembership = false;
  try {
    await Membership.create({
      user: userId,
      community: community._id,
      role: 'member',
    });
    createdMembership = true;
  } catch (err) {
    if (!err || err.code !== DUPLICATE_KEY_ERROR) {
      throw err;
    }
  }

  if (createdMembership) {
    const updated = await Community.findByIdAndUpdate(
      community._id,
      { $inc: { memberCount: 1 } },
      { new: true }
    )
      .select('name memberCount')
      .lean();

    return {
      communityName: updated ? updated.name : community.name,
      isMember: true,
      memberCount: updated ? updated.memberCount : community.memberCount + 1,
    };
  }

  const latest = await Community.findById(community._id).select('name memberCount').lean();

  return {
    communityName: latest ? latest.name : community.name,
    isMember: true,
    memberCount: latest ? latest.memberCount : community.memberCount,
  };
}

export async function leaveCommunity({ name, userId }) {
  const community = await Community.findOne({ nameLower: name.toLowerCase() }).select(
    '_id name creator moderators memberCount'
  );
  if (!community) {
    throw ApiError.notFound(`Community r/${name} not found`);
  }

  const uid = String(userId);
  const isCreator = String(community.creator) === uid;
  const isListedMod = Array.isArray(community.moderators)
    ? community.moderators.some((mod) => String(mod) === uid)
    : false;

  if (isCreator || (isListedMod && community.moderators.length <= 1)) {
    throw ApiError.badRequest('Community creator cannot leave as the sole moderator');
  }

  const deleted = await Membership.findOneAndDelete({
    user: userId,
    community: community._id,
  });

  if (deleted) {
    const updateDoc = { $inc: { memberCount: -1 } };
    if (isListedMod) {
      updateDoc.$pull = { moderators: userId };
    }

    const updated = await Community.findOneAndUpdate(
      { _id: community._id, memberCount: { $gt: 0 } },
      updateDoc,
      { new: true }
    )
      .select('name memberCount')
      .lean();

    if (!updated && isListedMod) {
      await Community.updateOne({ _id: community._id }, { $pull: { moderators: userId } });
    }

    const latest =
      updated || (await Community.findById(community._id).select('name memberCount').lean());

    return {
      communityName: latest ? latest.name : community.name,
      isMember: false,
      memberCount: latest ? latest.memberCount : community.memberCount,
    };
  }

  const latest = await Community.findById(community._id).select('name memberCount').lean();

  return {
    communityName: latest ? latest.name : community.name,
    isMember: false,
    memberCount: latest ? latest.memberCount : community.memberCount,
  };
}

export async function listCommunityPosts({
  name,
  sort = 'new',
  cursor = null,
  limit = 20,
  viewerId = null,
}) {
  const community = await Community.findOne({ nameLower: name.toLowerCase() }).select('_id').lean();
  if (!community) {
    throw ApiError.notFound(`Community r/${name} not found`);
  }

  return listPaginatedPosts({
    filter: { community: community._id },
    sort,
    cursor,
    limit,
    viewerId,
  });
}
