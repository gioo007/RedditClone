import { MOCK_COMMENTS, MOCK_COMMUNITIES, MOCK_POSTS, MOCK_USERS } from './mockData.js';

let postsState = structuredClone(MOCK_POSTS);
let commentsState = structuredClone(MOCK_COMMENTS);
let communitiesState = structuredClone(MOCK_COMMUNITIES);
let usersState = structuredClone(MOCK_USERS);
let currentUser = usersState[0];
let idCounter = 500;

export function resetMockState() {
  postsState = structuredClone(MOCK_POSTS);
  commentsState = structuredClone(MOCK_COMMENTS);
  communitiesState = structuredClone(MOCK_COMMUNITIES);
  usersState = structuredClone(MOCK_USERS);
  currentUser = usersState[0];
  idCounter = 500;
}

function nextMockId(prefix = '65f1a2b3c4d5e6f7a8b9') {
  idCounter += 1;
  return `${prefix}${String(idCounter).padStart(4, '0')}`;
}

function paginateItems(items, urlObj) {
  const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit')) || 20));
  const cursor = urlObj.searchParams.get('cursor');
  let startIndex = 0;
  if (cursor) {
    const idx = items.findIndex((item) => item._id === cursor);
    if (idx !== -1) startIndex = idx + 1;
  }
  const slice = items.slice(startIndex, startIndex + limit);
  const hasMore = startIndex + limit < items.length;
  const nextCursor = hasMore && slice.length > 0 ? slice[slice.length - 1]._id : null;

  return {
    success: true,
    data: slice,
    pagination: { nextCursor, hasMore, limit },
  };
}

function sortPosts(items, sortParam) {
  const list = [...items].filter((item) => !item.isDeleted && !item.isRemoved);
  if (sortParam === 'top') {
    list.sort((a, b) => b.score - a.score);
  } else if (sortParam === 'hot') {
    list.sort((a, b) => {
      const scoreA = a.score + a.commentCount * 2;
      const scoreB = b.score + b.commentCount * 2;
      return scoreB - scoreA;
    });
  } else {
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  return list;
}

function applyVoteMutation(target, targetType, value) {
  const prev = target.userVote || 0;
  const delta = value - prev;
  const upDelta = (value === 1 ? 1 : 0) - (prev === 1 ? 1 : 0);
  const downDelta = (value === -1 ? 1 : 0) - (prev === -1 ? 1 : 0);

  target.score += delta;
  target.upvoteCount = Math.max(0, target.upvoteCount + upDelta);
  target.downvoteCount = Math.max(0, target.downvoteCount + downDelta);
  target.userVote = value;

  return {
    success: true,
    data: {
      targetId: target._id,
      targetType,
      score: target.score,
      upvoteCount: target.upvoteCount,
      downvoteCount: target.downvoteCount,
      userVote: target.userVote,
    },
  };
}

function mockError(message, statusCode = 404, code = 'NOT_FOUND') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  throw err;
}

function mockNotFound(message = 'Resource not found') {
  mockError(message, 404, 'NOT_FOUND');
}

/**
 * Lightweight mock router matching `docs/openapi.yaml` shapes when `VITE_USE_MOCKS=true`
 * or when falling back for unimplemented backend tracks.
 */
export async function handleMockRequest(path, { method = 'GET', body } = {}) {
  const normalizedMethod = method.toUpperCase();
  const urlObj = new URL(path.startsWith('http') ? path : `http://mock.local${path}`);
  const pathname = urlObj.pathname.replace(/^\/api/, '') || '/';

  if (normalizedMethod === 'GET' && pathname === '/health') {
    return {
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/register') {
    const username = (body?.username || 'new_bee').trim().toLowerCase();
    const existing = usersState.find((u) => u.username.toLowerCase() === username);
    if (existing) {
      currentUser = existing;
    } else {
      const now = new Date().toISOString();
      const created = {
        _id: nextMockId(),
        username,
        displayName: body?.username?.trim() || username,
        email: body?.email || `${username}@hivepost.app`,
        bio: 'New member of HivePost.',
        avatarUrl: '',
        bannerUrl: '',
        karma: { post: 1, comment: 0 },
        createdAt: now,
        updatedAt: now,
      };
      usersState.unshift(created);
      currentUser = created;
    }
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/login') {
    const identifier = (body?.identifier || '').trim().toLowerCase();
    const matched = usersState.find(
      (u) => u.username.toLowerCase() === identifier || (u.email || '').toLowerCase() === identifier
    );
    if (matched) currentUser = matched;
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/refresh') {
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/logout') {
    return { success: true, data: { loggedOut: true } };
  }

  if (normalizedMethod === 'GET' && pathname === '/auth/me') {
    return { success: true, data: currentUser };
  }

  if (normalizedMethod === 'PATCH' && pathname === '/users/me') {
    if (body?.displayName !== undefined) currentUser.displayName = String(body.displayName).trim();
    if (body?.bio !== undefined) currentUser.bio = String(body.bio).trim();
    if (body?.avatarUrl !== undefined) currentUser.avatarUrl = String(body.avatarUrl).trim();
    if (body?.bannerUrl !== undefined) currentUser.bannerUrl = String(body.bannerUrl).trim();
    currentUser.updatedAt = new Date().toISOString();

    postsState.forEach((post) => {
      if (post.author._id === currentUser._id) {
        post.author.displayName = currentUser.displayName;
        post.author.avatarUrl = currentUser.avatarUrl;
      }
    });
    commentsState.forEach((comment) => {
      if (comment.author._id === currentUser._id) {
        comment.author.displayName = currentUser.displayName;
        comment.author.avatarUrl = currentUser.avatarUrl;
      }
    });
    return { success: true, data: currentUser };
  }

  const userPostsMatch = pathname.match(/^\/users\/([^/]+)\/posts$/);
  if (userPostsMatch && normalizedMethod === 'GET') {
    const username = decodeURIComponent(userPostsMatch[1]).toLowerCase();
    const filtered = postsState.filter((p) => p.author.username.toLowerCase() === username);
    const sorted = sortPosts(filtered, urlObj.searchParams.get('sort') || 'new');
    return paginateItems(sorted, urlObj);
  }

  const userCommentsMatch = pathname.match(/^\/users\/([^/]+)\/comments$/);
  if (userCommentsMatch && normalizedMethod === 'GET') {
    const username = decodeURIComponent(userCommentsMatch[1]).toLowerCase();
    const filtered = commentsState
      .filter((c) => c.author.username.toLowerCase() === username && !c.isDeleted)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((comment) => {
        const post = postsState.find((p) => p._id === comment.post);
        return {
          ...comment,
          postTitle: post?.title || 'Discussion thread',
          communityName: post?.community?.name || 'webdev',
        };
      });
    return paginateItems(filtered, urlObj);
  }

  const userDetailMatch = pathname.match(/^\/users\/([^/]+)$/);
  if (userDetailMatch && normalizedMethod === 'GET') {
    const username = decodeURIComponent(userDetailMatch[1]).toLowerCase();
    const found = usersState.find((u) => u.username.toLowerCase() === username);
    if (!found) mockNotFound(`User u/${userDetailMatch[1]} not found`);
    return { success: true, data: found };
  }

  if (normalizedMethod === 'GET' && (pathname === '/feed' || pathname === '/posts')) {
    const sorted = sortPosts(postsState, urlObj.searchParams.get('sort') || 'new');
    return paginateItems(sorted, urlObj);
  }

  if (normalizedMethod === 'GET' && pathname === '/communities') {
    return paginateItems(communitiesState, urlObj);
  }

  if (normalizedMethod === 'POST' && pathname === '/communities') {
    const rawName = String(body?.name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');
    if (rawName.length < 3) {
      mockError(
        'Hive name must be at least 3 letters, numbers, or underscores.',
        400,
        'VALIDATION_ERROR'
      );
    }
    if (communitiesState.some((c) => c.name.toLowerCase() === rawName)) {
      mockError(`Hive h/${rawName} already exists.`, 409, 'CONFLICT');
    }
    const now = new Date().toISOString();
    const created = {
      _id: nextMockId(),
      name: rawName,
      title: String(body?.title || rawName).trim(),
      description: String(body?.description || 'A brand new community on HivePost.').trim(),
      iconUrl: '',
      bannerUrl: '',
      accentColor: '#E07A00',
      category: String(body?.category || 'Community'),
      rules: [
        {
          title: 'Be welcoming',
          description: 'Keep discussions thoughtful, respectful, and helpful.',
        },
      ],
      creator: {
        _id: currentUser._id,
        username: currentUser.username,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl,
      },
      moderators: [
        {
          _id: currentUser._id,
          username: currentUser.username,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
        },
      ],
      memberCount: 1,
      postCount: 0,
      isMember: true,
      isModerator: true,
      createdAt: now,
      updatedAt: now,
    };
    communitiesState.unshift(created);
    return { success: true, data: created };
  }

  const communityJoinMatch = pathname.match(/^\/communities\/([^/]+)\/(join|leave)$/);
  if (communityJoinMatch && normalizedMethod === 'POST') {
    const name = decodeURIComponent(communityJoinMatch[1]).toLowerCase();
    const action = communityJoinMatch[2];
    const found = communitiesState.find((c) => c.name.toLowerCase() === name);
    if (!found) mockNotFound(`Hive h/${communityJoinMatch[1]} not found`);
    if (action === 'join' && !found.isMember) {
      found.isMember = true;
      found.memberCount += 1;
    } else if (action === 'leave' && found.isMember) {
      found.isMember = false;
      found.memberCount = Math.max(0, found.memberCount - 1);
    }
    return { success: true, data: found };
  }

  const communityPostsMatch = pathname.match(/^\/communities\/([^/]+)\/posts$/);
  if (communityPostsMatch && normalizedMethod === 'GET') {
    const name = decodeURIComponent(communityPostsMatch[1]).toLowerCase();
    const filtered = postsState.filter((p) => p.community.name.toLowerCase() === name);
    const sorted = sortPosts(filtered, urlObj.searchParams.get('sort') || 'new');
    return paginateItems(sorted, urlObj);
  }

  if (communityPostsMatch && normalizedMethod === 'POST') {
    const name = decodeURIComponent(communityPostsMatch[1]).toLowerCase();
    const community = communitiesState.find((c) => c.name.toLowerCase() === name);
    if (!community) mockNotFound(`Hive h/${communityPostsMatch[1]} not found`);
    const title = String(body?.title || '').trim();
    if (!title) mockError('Post title is required.', 400, 'VALIDATION_ERROR');
    const now = new Date().toISOString();
    const newPost = {
      _id: nextMockId(),
      title,
      type: body?.type || 'text',
      content: String(body?.content || '').trim(),
      linkUrl: String(body?.linkUrl || '').trim(),
      imageUrl: String(body?.imageUrl || '').trim(),
      author: {
        _id: currentUser._id,
        username: currentUser.username,
        displayName: currentUser.displayName || currentUser.username,
        avatarUrl: currentUser.avatarUrl || '',
      },
      community: {
        _id: community._id,
        name: community.name,
        title: community.title,
        iconUrl: community.iconUrl || '',
      },
      score: 1,
      upvoteCount: 1,
      downvoteCount: 0,
      commentCount: 0,
      userVote: 1,
      aiSummary: null,
      isDeleted: false,
      isRemoved: false,
      removedReason: null,
      editedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    postsState.unshift(newPost);
    community.postCount += 1;
    currentUser.karma.post += 1;
    return { success: true, data: newPost };
  }

  const communityDetailMatch = pathname.match(/^\/communities\/([^/]+)$/);
  if (communityDetailMatch && normalizedMethod === 'GET') {
    const name = decodeURIComponent(communityDetailMatch[1]).toLowerCase();
    const found = communitiesState.find((c) => c.name.toLowerCase() === name);
    if (!found) mockNotFound(`Hive h/${communityDetailMatch[1]} not found`);
    return { success: true, data: found };
  }

  const postDetailMatch = pathname.match(/^\/posts\/([^/]+)$/);
  if (postDetailMatch && normalizedMethod === 'GET') {
    const post = postsState.find((p) => p._id === postDetailMatch[1]);
    if (!post) mockNotFound('Post not found');
    return { success: true, data: post };
  }

  if (postDetailMatch && normalizedMethod === 'DELETE') {
    const post = postsState.find((p) => p._id === postDetailMatch[1]);
    if (!post) mockNotFound('Post not found');
    post.isDeleted = true;
    return { success: true, data: { deleted: true, _id: post._id } };
  }

  const postVoteMatch = pathname.match(/^\/posts\/([^/]+)\/vote$/);
  if (postVoteMatch && normalizedMethod === 'PUT') {
    const post = postsState.find((p) => p._id === postVoteMatch[1]);
    if (!post) mockNotFound('Post not found');
    return applyVoteMutation(post, 'Post', Number(body?.value ?? 0));
  }

  const postSummaryMatch = pathname.match(/^\/posts\/([^/]+)\/summary$/);
  if (postSummaryMatch && normalizedMethod === 'POST') {
    const post = postsState.find((p) => p._id === postSummaryMatch[1]);
    if (!post) mockNotFound('Post not found');
    const cached = Boolean(post.aiSummary?.text);
    if (!cached) {
      const snippet = (post.content || post.linkUrl || post.title).slice(0, 150);
      post.aiSummary = {
        text: `Key takeaway from "${post.title}": ${snippet}${snippet.length >= 150 ? '…' : ''}`,
        generatedAt: new Date().toISOString(),
        model: 'hivepost-nectar-v1',
      };
    }
    return {
      success: true,
      data: {
        postId: post._id,
        summary: post.aiSummary.text,
        model: post.aiSummary.model,
        generatedAt: post.aiSummary.generatedAt,
        cached,
      },
    };
  }

  const postCommentsMatch = pathname.match(/^\/posts\/([^/]+)\/comments$/);
  if (postCommentsMatch && normalizedMethod === 'GET') {
    const sortParam = urlObj.searchParams.get('sort') || 'top';
    const list = [...commentsState.filter((c) => c.post === postCommentsMatch[1])];
    if (sortParam === 'new') {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else {
      list.sort((a, b) => b.score - a.score);
    }
    return { success: true, data: list };
  }

  if (postCommentsMatch && normalizedMethod === 'POST') {
    const post = postsState.find((p) => p._id === postCommentsMatch[1]);
    if (!post) mockNotFound('Post not found');
    const content = String(body?.content || '').trim();
    if (!content) mockError('Comment cannot be empty.', 400, 'VALIDATION_ERROR');
    const parentId = body?.parentCommentId ?? body?.parentComment ?? null;
    const parent = parentId ? commentsState.find((c) => c._id === parentId) : null;
    const now = new Date().toISOString();
    const created = {
      _id: nextMockId(),
      post: post._id,
      community: post.community._id,
      author: {
        _id: currentUser._id,
        username: currentUser.username,
        displayName: currentUser.displayName || currentUser.username,
        avatarUrl: currentUser.avatarUrl || '',
      },
      parentComment: parent ? parent._id : null,
      depth: parent ? Math.min(parent.depth + 1, 10) : 0,
      content,
      score: 1,
      upvoteCount: 1,
      downvoteCount: 0,
      userVote: 1,
      isDeleted: false,
      isRemoved: false,
      removedReason: null,
      editedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    commentsState.push(created);
    post.commentCount += 1;
    currentUser.karma.comment += 1;
    return { success: true, data: created };
  }

  const commentVoteMatch = pathname.match(/^\/comments\/([^/]+)\/vote$/);
  if (commentVoteMatch && normalizedMethod === 'PUT') {
    const comment = commentsState.find((c) => c._id === commentVoteMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    return applyVoteMutation(comment, 'Comment', Number(body?.value ?? 0));
  }

  const commentRemoveMatch = pathname.match(/^\/comments\/([^/]+)\/remove$/);
  if (commentRemoveMatch && normalizedMethod === 'POST') {
    const comment = commentsState.find((c) => c._id === commentRemoveMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    const wasActive = !comment.isDeleted && !comment.isRemoved;
    comment.isRemoved = true;
    comment.content = '[removed by moderator]';
    comment.removedReason = body?.reason || null;
    if (wasActive) {
      const post = postsState.find((p) => p._id === comment.post);
      if (post) post.commentCount = Math.max(0, post.commentCount - 1);
    }
    return { success: true, data: comment };
  }

  const commentItemMatch = pathname.match(/^\/comments\/([^/]+)$/);
  if (commentItemMatch && normalizedMethod === 'PATCH') {
    const comment = commentsState.find((c) => c._id === commentItemMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    comment.content = String(body?.content || '').trim();
    comment.editedAt = new Date().toISOString();
    return { success: true, data: comment };
  }

  if (commentItemMatch && normalizedMethod === 'DELETE') {
    const comment = commentsState.find((c) => c._id === commentItemMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    const wasActive = !comment.isDeleted && !comment.isRemoved;
    comment.isDeleted = true;
    comment.content = '[deleted]';
    comment.author = {
      _id: '000000000000000000000000',
      username: '[deleted]',
      displayName: '[deleted]',
      avatarUrl: '',
    };
    if (wasActive) {
      const post = postsState.find((p) => p._id === comment.post);
      if (post) post.commentCount = Math.max(0, post.commentCount - 1);
    }
    return { success: true, data: comment };
  }

  if (normalizedMethod === 'GET' && pathname === '/search') {
    const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
    const type = urlObj.searchParams.get('type') || 'all';
    const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit')) || 20));
    const matchedCommunities = communitiesState.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
    );
    const matchedUsers = usersState.filter(
      (u) =>
        !q ||
        u.username.toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.bio || '').toLowerCase().includes(q)
    );
    const matchedPosts = postsState.filter(
      (p) =>
        !p.isDeleted &&
        (!q ||
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.community.name.toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q))
    );

    if (type === 'communities') {
      const page = paginateItems(matchedCommunities, urlObj);
      return {
        success: true,
        data: { communities: page.data, users: [] },
        pagination: page.pagination,
      };
    }

    if (type === 'users') {
      const page = paginateItems(matchedUsers, urlObj);
      return {
        success: true,
        data: { communities: [], users: page.data },
        pagination: page.pagination,
      };
    }

    return {
      success: true,
      data: {
        communities: matchedCommunities.slice(0, limit),
        users: matchedUsers.slice(0, limit),
        posts: matchedPosts.slice(0, limit),
      },
      pagination: { nextCursor: null, hasMore: false, limit },
    };
  }

  mockNotFound(`No mock handler registered for ${normalizedMethod} ${pathname}`);
}
