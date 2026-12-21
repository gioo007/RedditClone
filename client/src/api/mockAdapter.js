import {
  MOCK_COMMENTS,
  MOCK_COMMUNITIES,
  MOCK_NOTIFICATIONS,
  MOCK_POSTS,
  MOCK_USERS,
} from './mockData.js';

let postsState = structuredClone(MOCK_POSTS);
let commentsState = structuredClone(MOCK_COMMENTS);
let communitiesState = structuredClone(MOCK_COMMUNITIES);
let usersState = structuredClone(MOCK_USERS);
let notificationsState = structuredClone(MOCK_NOTIFICATIONS);
let currentUser = usersState[0];
let savedState = {};
let idCounter = 500;

export function resetMockState() {
  postsState = structuredClone(MOCK_POSTS);
  commentsState = structuredClone(MOCK_COMMENTS);
  communitiesState = structuredClone(MOCK_COMMUNITIES);
  usersState = structuredClone(MOCK_USERS);
  currentUser = usersState[0];
  savedState = {};
  notificationsState = structuredClone(MOCK_NOTIFICATIONS);
  idCounter = 500;
}

function nextMockId(prefix = '65f1a2b3c4d5e6f7a8b9') {
  idCounter += 1;
  return `${prefix}${String(idCounter).padStart(4, '0')}`;
}

function mockImageUrl(data) {
  return `data:image/jpeg;base64,${data}`;
}

function syncCurrentAuthor() {
  currentUser.updatedAt = new Date().toISOString();
  [...postsState, ...commentsState].forEach((item) => {
    if (item.author._id === currentUser._id) {
      item.author.displayName = currentUser.displayName;
      item.author.avatarUrl = currentUser.avatarUrl;
    }
  });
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
    list.sort(
      (a, b) =>
        b.score - a.score || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } else if (sortParam === 'popular' || sortParam === 'best') {
    const scoreOf = (p) => (p.score || 0) * 2 + (p.commentCount || 0) * 3;
    list.sort((a, b) => scoreOf(b) - scoreOf(a));
  } else {
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  return list;
}

function visibleSavedPosts() {
  return (savedState[currentUser._id] || [])
    .map((id) => postsState.find((post) => post._id === id))
    .filter((post) => post && !post.isDeleted && !post.isRemoved);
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

function isCurrentUserModerator(community) {
  if (!community || !currentUser) return false;
  if (community.isModerator) return true;
  if (community.creator?._id === currentUser._id) return true;
  return Boolean(
    community.moderators?.some(
      (mod) => mod._id === currentUser._id || mod.username === currentUser.username
    )
  );
}

function withDynamicModFlag(community) {
  return {
    ...community,
    isModerator: isCurrentUserModerator(community),
  };
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Lightweight mock router matching `docs/openapi.yaml` shapes when `VITE_USE_MOCKS=true`.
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

  if (normalizedMethod === 'POST' && pathname === '/auth/register/verify') {
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/google') {
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/google/complete') {
    const username = (body?.username || currentUser.username).trim().toLowerCase();
    currentUser = { ...currentUser, username };
    return {
      success: true,
      data: {
        user: currentUser,
        token: 'mock-jwt-token-hivepost',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/forgot-password') {
    return {
      success: true,
      data: {
        message: 'If an account matches that email, a 6-digit verification code has been sent.',
      },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/forgot-password/verify') {
    return {
      success: true,
      data: { resetToken: 'mock-reset-token-hivepost' },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/forgot-password/reset') {
    return {
      success: true,
      data: { reset: true },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/change-password/request') {
    return {
      success: true,
      data: { maskedEmail: currentUser.email || 'user@hivepost.app' },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/change-password/verify') {
    return {
      success: true,
      data: { resetToken: 'mock-change-pw-token-hivepost' },
    };
  }

  if (normalizedMethod === 'POST' && pathname === '/auth/change-password/confirm') {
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
    if (body?.notificationPrefs) {
      currentUser.notificationPrefs = {
        replies: true,
        upvotes: true,
        mentions: true,
        ...currentUser.notificationPrefs,
        ...body.notificationPrefs,
      };
    }
    syncCurrentAuthor();
    return { success: true, data: currentUser };
  }

  const photoMatch = pathname.match(/^\/users\/me\/(avatar|banner)$/);
  if (photoMatch && ['PUT', 'DELETE'].includes(normalizedMethod)) {
    if (normalizedMethod === 'PUT' && !body?.data) {
      mockError('Choose a photo first', 400, 'VALIDATION_ERROR');
    }
    currentUser[`${photoMatch[1]}Url`] = normalizedMethod === 'PUT' ? mockImageUrl(body.data) : '';
    syncCurrentAuthor();
    return { success: true, data: currentUser };
  }

  if (normalizedMethod === 'GET' && pathname === '/notifications') {
    const unreadCount = notificationsState.filter((n) => !n.read).length;
    return { ...paginateItems(notificationsState, urlObj), unreadCount };
  }

  const notificationReadMatch = pathname.match(/^\/notifications\/(?:([^/]+)\/read|read-all)$/);
  if (notificationReadMatch && normalizedMethod === 'POST') {
    const id = notificationReadMatch[1];
    const targets = notificationsState.filter((n) => !id || n._id === id);
    if (id && targets.length === 0) mockNotFound('Notification not found');
    targets.forEach((n) => {
      n.read = true;
    });
    return {
      success: true,
      data: { unreadCount: notificationsState.filter((n) => !n.read).length },
    };
  }

  if (normalizedMethod === 'GET' && pathname === '/users/me/saved') {
    return paginateItems(visibleSavedPosts(), urlObj);
  }

  if (normalizedMethod === 'GET' && pathname === '/users/me/saved/ids') {
    return { success: true, data: visibleSavedPosts().map((post) => post._id) };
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
      .filter((c) => c.author.username.toLowerCase() === username && !c.isDeleted && !c.isRemoved)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((comment) => {
        const post = postsState.find((p) => p._id === comment.post);
        const postTitle = post?.title || 'Discussion thread';
        const communityName = post?.community?.name || 'webdev';
        return {
          ...comment,
          postTitle,
          communityName,
          postInfo: {
            title: postTitle,
            communityName,
          },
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

  if (normalizedMethod === 'GET' && pathname === '/feed') {
    const joinedNames = new Set(
      communitiesState.filter((c) => c.isMember).map((c) => c.name.toLowerCase())
    );
    const source =
      joinedNames.size > 0
        ? postsState.filter((p) => joinedNames.has(p.community.name.toLowerCase()))
        : postsState;
    const sorted = sortPosts(source, urlObj.searchParams.get('sort') || 'new');
    return paginateItems(sorted, urlObj);
  }

  if (normalizedMethod === 'GET' && pathname === '/posts') {
    const sorted = sortPosts(postsState, urlObj.searchParams.get('sort') || 'new');
    return paginateItems(sorted, urlObj);
  }

  if (normalizedMethod === 'GET' && pathname === '/communities') {
    const memberOnly = urlObj.searchParams.get('memberOnly') === 'true';
    const sortParam = urlObj.searchParams.get('sort') || 'members';
    const filtered = memberOnly ? communitiesState.filter((c) => c.isMember) : communitiesState;
    const sorted = [...filtered].sort((a, b) =>
      sortParam === 'new'
        ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        : b.memberCount - a.memberCount
    );
    return paginateItems(sorted.map(withDynamicModFlag), urlObj);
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
      iconUrl: String(body?.iconUrl || '').trim(),
      bannerUrl: String(body?.bannerUrl || '').trim(),
      accentColor: '#E07A00',
      category: String(body?.category || 'Community'),
      rules: Array.isArray(body?.rules)
        ? body.rules
        : [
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
      if (isCurrentUserModerator(found) && (found.moderators?.length || 1) <= 1) {
        mockError(
          'Community creator cannot leave while they are the sole moderator.',
          400,
          'VALIDATION_ERROR'
        );
      }
      found.isMember = false;
      found.memberCount = Math.max(0, found.memberCount - 1);
    }
    return {
      success: true,
      data: {
        communityName: found.name,
        isMember: found.isMember,
        memberCount: found.memberCount,
      },
    };
  }

  const communityPostsMatch = pathname.match(/^\/communities\/([^/]+)\/posts$/);
  if (communityPostsMatch && normalizedMethod === 'GET') {
    const name = decodeURIComponent(communityPostsMatch[1]).toLowerCase();
    const community = communitiesState.find((c) => c.name.toLowerCase() === name);
    if (!community) mockNotFound(`Hive h/${communityPostsMatch[1]} not found`);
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
    if (body?.type === 'image' && !body.image?.data) {
      mockError('A photo is required when post type is image', 400, 'VALIDATION_ERROR');
    }
    const now = new Date().toISOString();
    const newPost = {
      _id: nextMockId(),
      title,
      type: body?.type || 'text',
      content: String(body?.content || '').trim(),
      linkUrl: String(body?.linkUrl || '').trim(),
      imageUrl: body?.type === 'image' ? mockImageUrl(body.image.data) : '',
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
    return { success: true, data: withDynamicModFlag(found) };
  }

  if (communityDetailMatch && normalizedMethod === 'PATCH') {
    const name = decodeURIComponent(communityDetailMatch[1]).toLowerCase();
    const found = communitiesState.find((c) => c.name.toLowerCase() === name);
    if (!found) mockNotFound(`Hive h/${communityDetailMatch[1]} not found`);
    if (!isCurrentUserModerator(found)) {
      mockError('Only community moderators can update community settings.', 403, 'FORBIDDEN');
    }

    if (body?.title !== undefined) found.title = String(body.title).trim();
    if (body?.description !== undefined) found.description = String(body.description).trim();
    if (body?.iconUrl !== undefined) found.iconUrl = String(body.iconUrl).trim();
    if (body?.bannerUrl !== undefined) found.bannerUrl = String(body.bannerUrl).trim();
    if (Array.isArray(body?.rules)) {
      found.rules = body.rules.map((r) => ({
        title: String(r.title || '').trim(),
        description: String(r.description || '').trim(),
      }));
    }
    found.updatedAt = new Date().toISOString();

    postsState.forEach((post) => {
      if (post.community._id === found._id) {
        post.community.title = found.title;
        post.community.iconUrl = found.iconUrl;
      }
    });

    return { success: true, data: withDynamicModFlag(found) };
  }

  const postDetailMatch = pathname.match(/^\/posts\/([^/]+)$/);
  if (postDetailMatch && normalizedMethod === 'GET') {
    const post = postsState.find((p) => p._id === postDetailMatch[1]);
    if (!post) mockNotFound('Post not found');
    return { success: true, data: post };
  }

  if (postDetailMatch && normalizedMethod === 'PATCH') {
    const post = postsState.find((p) => p._id === postDetailMatch[1]);
    if (!post) mockNotFound('Post not found');
    if (post.author._id !== currentUser._id) {
      mockError('Only the post author can edit this post', 403, 'FORBIDDEN');
    }
    if (post.isDeleted || post.isRemoved) {
      mockError('Cannot edit a deleted or removed post', 400, 'VALIDATION_ERROR');
    }

    let bodyChanged = false;
    if (body?.content !== undefined && body.content !== post.content) {
      post.content = String(body.content);
      bodyChanged = true;
    }
    if (body?.linkUrl !== undefined) {
      if (post.type !== 'link') {
        mockError('linkUrl can only be updated on link posts', 400, 'VALIDATION_ERROR');
      }
      if (!isValidHttpUrl(body.linkUrl)) {
        mockError('linkUrl must be a valid http(s) URL', 400, 'VALIDATION_ERROR');
      }
      if (body.linkUrl !== post.linkUrl) {
        post.linkUrl = body.linkUrl;
        bodyChanged = true;
      }
    }
    if (body?.image !== undefined) {
      if (post.type !== 'image') {
        mockError('The photo can only be updated on image posts', 400, 'VALIDATION_ERROR');
      }
      post.imageUrl = mockImageUrl(body.image.data);
      bodyChanged = true;
    }

    const now = new Date().toISOString();
    post.editedAt = now;
    post.updatedAt = now;
    if (bodyChanged) {
      post.aiSummary = null;
    }

    return { success: true, data: post };
  }

  if (postDetailMatch && normalizedMethod === 'DELETE') {
    const post = postsState.find((p) => p._id === postDetailMatch[1]);
    if (!post) mockNotFound('Post not found');
    const wasActive = !post.isDeleted && !post.isRemoved;
    post.isDeleted = true;
    post.content = '[deleted]';
    post.linkUrl = '';
    post.imageUrl = '';
    if (wasActive) {
      const community = communitiesState.find((c) => c._id === post.community._id);
      if (community) community.postCount = Math.max(0, community.postCount - 1);
    }
    return { success: true, data: { _id: post._id, isDeleted: true } };
  }

  const postRemoveMatch = pathname.match(/^\/posts\/([^/]+)\/remove$/);
  if (postRemoveMatch && normalizedMethod === 'POST') {
    const post = postsState.find((p) => p._id === postRemoveMatch[1]);
    if (!post) mockNotFound('Post not found');
    const community = communitiesState.find((c) => c._id === post.community._id);
    if (!isCurrentUserModerator(community)) {
      mockError('Only community moderators can remove posts.', 403, 'FORBIDDEN');
    }
    const wasActive = !post.isDeleted && !post.isRemoved;
    post.isRemoved = true;
    post.removedReason =
      body?.reason && String(body.reason).trim() ? String(body.reason).trim() : null;
    post.content = '[removed by moderator]';
    post.linkUrl = '';
    post.imageUrl = '';
    post.updatedAt = new Date().toISOString();
    if (wasActive && community) {
      community.postCount = Math.max(0, community.postCount - 1);
    }
    return { success: true, data: post };
  }

  const postVoteMatch = pathname.match(/^\/posts\/([^/]+)\/vote$/);
  if (postVoteMatch && normalizedMethod === 'PUT') {
    const post = postsState.find((p) => p._id === postVoteMatch[1]);
    if (!post || post.isDeleted || post.isRemoved) mockNotFound('Post not found');
    return applyVoteMutation(post, 'Post', Number(body?.value ?? 0));
  }

  const postSaveMatch = pathname.match(/^\/posts\/([^/]+)\/save$/);
  if (postSaveMatch && ['PUT', 'DELETE'].includes(normalizedMethod)) {
    const postId = postSaveMatch[1];
    const saved = normalizedMethod === 'PUT';
    const ids = savedState[currentUser._id] || [];
    if (saved) {
      const post = postsState.find((p) => p._id === postId);
      if (!post || post.isDeleted || post.isRemoved) mockNotFound('Post not found');
      if (!ids.includes(postId)) savedState[currentUser._id] = [postId, ...ids];
    } else {
      savedState[currentUser._id] = ids.filter((id) => id !== postId);
    }
    return { success: true, data: { postId, saved } };
  }

  const postSummaryMatch = pathname.match(/^\/posts\/([^/]+)\/summary$/);
  if (postSummaryMatch && normalizedMethod === 'POST') {
    const post = postsState.find((p) => p._id === postSummaryMatch[1]);
    if (!post) mockNotFound('Post not found');
    const cached = Boolean(post.aiSummary?.text);
    if (!cached) {
      const snippet = (post.content || post.linkUrl || post.imageUrl || post.title).slice(0, 150);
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

  const commentDetailMatch = pathname.match(/^\/comments\/([^/]+)$/);
  if (commentDetailMatch && normalizedMethod === 'PATCH') {
    const comment = commentsState.find((c) => c._id === commentDetailMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    if (comment.author._id !== currentUser._id) {
      mockError('Only the comment author can edit this comment.', 403, 'FORBIDDEN');
    }
    if (comment.isDeleted || comment.isRemoved) {
      mockError('Cannot edit a deleted or removed comment.', 400, 'VALIDATION_ERROR');
    }
    const content = String(body?.content || '').trim();
    if (!content) mockError('Comment cannot be empty.', 400, 'VALIDATION_ERROR');
    const now = new Date().toISOString();
    comment.content = content;
    comment.editedAt = now;
    comment.updatedAt = now;
    return { success: true, data: comment };
  }

  if (commentDetailMatch && normalizedMethod === 'DELETE') {
    const comment = commentsState.find((c) => c._id === commentDetailMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    if (comment.author._id !== currentUser._id) {
      mockError('Only the comment author can delete this comment.', 403, 'FORBIDDEN');
    }
    const wasActive = !comment.isDeleted && !comment.isRemoved;
    comment.isDeleted = true;
    comment.content = '[deleted]';
    comment.author = {
      _id: '000000000000000000000000',
      username: '[deleted]',
      displayName: '[deleted]',
      avatarUrl: '',
    };
    comment.updatedAt = new Date().toISOString();
    if (wasActive) {
      const post = postsState.find((p) => p._id === comment.post);
      if (post) post.commentCount = Math.max(0, post.commentCount - 1);
    }
    return { success: true, data: comment };
  }

  const commentRemoveMatch = pathname.match(/^\/comments\/([^/]+)\/remove$/);
  if (commentRemoveMatch && normalizedMethod === 'POST') {
    const comment = commentsState.find((c) => c._id === commentRemoveMatch[1]);
    if (!comment) mockNotFound('Comment not found');
    const community = communitiesState.find((c) => c._id === comment.community);
    if (!isCurrentUserModerator(community)) {
      mockError('Only community moderators can remove comments.', 403, 'FORBIDDEN');
    }
    const wasActive = !comment.isDeleted && !comment.isRemoved;
    comment.isRemoved = true;
    comment.removedReason =
      body?.reason && String(body.reason).trim() ? String(body.reason).trim() : null;
    comment.content = '[removed by moderator]';
    comment.updatedAt = new Date().toISOString();
    if (wasActive) {
      const post = postsState.find((p) => p._id === comment.post);
      if (post) post.commentCount = Math.max(0, post.commentCount - 1);
    }
    return { success: true, data: comment };
  }

  const commentVoteMatch = pathname.match(/^\/comments\/([^/]+)\/vote$/);
  if (commentVoteMatch && normalizedMethod === 'PUT') {
    const comment = commentsState.find((c) => c._id === commentVoteMatch[1]);
    if (!comment || comment.isDeleted || comment.isRemoved) mockNotFound('Comment not found');
    return applyVoteMutation(comment, 'Comment', Number(body?.value ?? 0));
  }

  if (normalizedMethod === 'POST' && pathname === '/feedback') {
    const category = ['bug', 'feature', 'other'].includes(body?.category) ? body.category : 'other';
    const subject = String(body?.subject || '').trim();
    const message = String(body?.message || '').trim();
    if (subject.length < 3 || message.length < 10) {
      mockError('Please provide a valid subject and description.', 400, 'VALIDATION_ERROR');
    }
    return {
      success: true,
      data: {
        _id: nextMockId(),
        category,
        subject,
        message,
        pageUrl: String(body?.pageUrl || '').slice(0, 500),
        contactEmail: String(body?.contactEmail || '').trim(),
        user: currentUser?._id || null,
        status: 'open',
        createdAt: new Date().toISOString(),
      },
    };
  }

  if (normalizedMethod === 'GET' && pathname === '/search') {
    const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
    const type = urlObj.searchParams.get('type') || 'all';
    const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit')) || 20));
    const matchedCommunities = communitiesState
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q)
      )
      .map(withDynamicModFlag);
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
        !p.isRemoved &&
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
