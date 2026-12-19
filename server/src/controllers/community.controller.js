import {
  createCommunity,
  findCommunityDocumentByName,
  getCommunityByName,
  joinCommunity,
  leaveCommunity,
  listCommunities,
  listCommunityPosts,
  updateCommunity,
} from '../services/community.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listCommunitiesHandler = asyncHandler(async (req, res) => {
  const { sort, memberOnly, cursor, limit } = req.query;
  const result = await listCommunities({
    sort,
    memberOnly,
    cursor,
    limit,
    viewerId: req.user?._id ?? null,
  });

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
});

export const createCommunityHandler = asyncHandler(async (req, res) => {
  const { name, title, description, iconUrl, bannerUrl, rules } = req.body;
  const community = await createCommunity({
    creatorId: req.user._id,
    name,
    title,
    description,
    iconUrl,
    bannerUrl,
    rules,
  });

  res.status(201).json({
    success: true,
    data: community,
  });
});

export const getCommunityByNameHandler = asyncHandler(async (req, res) => {
  const community = await getCommunityByName({
    name: req.params.name,
    viewerId: req.user?._id ?? null,
  });

  res.status(200).json({
    success: true,
    data: community,
  });
});

export const loadCommunityByName = asyncHandler(async (req, _res, next) => {
  req.community = await findCommunityDocumentByName(req.params.name);
  next();
});

export const updateCommunityHandler = asyncHandler(async (req, res) => {
  const community = await updateCommunity({
    community: req.community,
    updates: req.body,
    viewerId: req.user._id,
  });

  res.status(200).json({
    success: true,
    data: community,
  });
});

export const joinCommunityHandler = asyncHandler(async (req, res) => {
  const result = await joinCommunity({
    name: req.params.name,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

export const leaveCommunityHandler = asyncHandler(async (req, res) => {
  const result = await leaveCommunity({
    name: req.params.name,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

export const listCommunityPostsHandler = asyncHandler(async (req, res) => {
  const { sort, cursor, limit } = req.query;
  const result = await listCommunityPosts({
    name: req.params.name,
    sort,
    cursor,
    limit,
    viewerId: req.user?._id ?? null,
  });

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
});
