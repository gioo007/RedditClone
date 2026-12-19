import { Membership } from '../models/index.js';
import { listPaginatedPosts } from './post.service.js';

export async function getGlobalPosts({
  sort = 'new',
  cursor = null,
  limit = 20,
  viewerId = null,
} = {}) {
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
} = {}) {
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
