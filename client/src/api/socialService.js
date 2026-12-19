import api, { USE_MOCKS } from './index.js';
import { handleMockRequest } from './mockAdapter.js';

function shouldFallbackToMock(err) {
  if (!err) return false;
  if (
    err.statusCode === 404 ||
    err.statusCode === 501 ||
    err.statusCode === 502 ||
    err.statusCode === 503
  ) {
    return true;
  }
  // Network error when Express server isn't running locally
  if (err.name === 'TypeError' || err.statusCode === undefined) {
    return true;
  }
  return false;
}

async function withMockFallback(liveCall, mockPath, mockOptions = {}) {
  if (USE_MOCKS) {
    return handleMockRequest(mockPath, mockOptions);
  }
  try {
    return await liveCall();
  } catch (err) {
    if (shouldFallbackToMock(err)) {
      return handleMockRequest(mockPath, mockOptions);
    }
    throw err;
  }
}

function withQuery(path, params) {
  if (!params) return path;
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  });
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

export const socialService = {
  getFeed: (params) => withMockFallback(() => api.feed.home(params), withQuery('/feed', params)),
  getCommunities: (params) =>
    withMockFallback(() => api.communities.list(params), withQuery('/communities', params)),
  getCommunity: (name) =>
    withMockFallback(
      () => api.communities.getByName(name),
      `/communities/${encodeURIComponent(name)}`
    ),
  createCommunity: (payload) =>
    withMockFallback(() => api.communities.create(payload), '/communities', {
      method: 'POST',
      body: payload,
    }),
  joinCommunity: (name) =>
    withMockFallback(
      () => api.communities.join(name),
      `/communities/${encodeURIComponent(name)}/join`,
      { method: 'POST' }
    ),
  leaveCommunity: (name) =>
    withMockFallback(
      () => api.communities.leave(name),
      `/communities/${encodeURIComponent(name)}/leave`,
      { method: 'POST' }
    ),
  getCommunityPosts: (name, params) =>
    withMockFallback(
      () => api.communities.listPosts(name, params),
      withQuery(`/communities/${encodeURIComponent(name)}/posts`, params)
    ),
  createPost: (name, payload) =>
    withMockFallback(
      () => api.communities.createPost(name, payload),
      `/communities/${encodeURIComponent(name)}/posts`,
      { method: 'POST', body: payload }
    ),
  getPost: (id) => withMockFallback(() => api.posts.getById(id), `/posts/${id}`),
  deletePost: (id) =>
    withMockFallback(() => api.posts.removeOwn(id), `/posts/${id}`, { method: 'DELETE' }),
  votePost: (id, value) =>
    withMockFallback(() => api.posts.vote(id, value), `/posts/${id}/vote`, {
      method: 'PUT',
      body: { value },
    }),
  summarizePost: (id) =>
    withMockFallback(() => api.posts.summarize(id), `/posts/${id}/summary`, { method: 'POST' }),
  getComments: (postId, params, options = {}) =>
    withMockFallback(
      () => api.comments.listByPost(postId, params, options),
      withQuery(`/posts/${postId}/comments`, params)
    ),
  createComment: (postId, payload) =>
    withMockFallback(() => api.comments.create(postId, payload), `/posts/${postId}/comments`, {
      method: 'POST',
      body: payload,
    }),
  updateComment: (commentId, content) =>
    withMockFallback(() => api.comments.update(commentId, content), `/comments/${commentId}`, {
      method: 'PATCH',
      body: { content },
    }),
  deleteComment: (commentId) =>
    withMockFallback(() => api.comments.removeOwn(commentId), `/comments/${commentId}`, {
      method: 'DELETE',
    }),
  removeComment: (commentId, reason) =>
    withMockFallback(
      () => api.comments.moderatorRemove(commentId, reason),
      `/comments/${commentId}/remove`,
      { method: 'POST', body: reason ? { reason } : {} }
    ),
  voteComment: (commentId, value) =>
    withMockFallback(() => api.comments.vote(commentId, value), `/comments/${commentId}/vote`, {
      method: 'PUT',
      body: { value },
    }),
  getUserProfile: (username) =>
    withMockFallback(
      () => api.users.getProfile(username),
      `/users/${encodeURIComponent(username)}`
    ),
  getUserPosts: (username, params) =>
    withMockFallback(
      () => api.users.listPosts(username, params),
      withQuery(`/users/${encodeURIComponent(username)}/posts`, params)
    ),
  getUserComments: (username, params) =>
    withMockFallback(
      () => api.users.listComments(username, params),
      withQuery(`/users/${encodeURIComponent(username)}/comments`, params)
    ),
  updateMe: (payload) =>
    withMockFallback(() => api.users.updateMe(payload), '/users/me', {
      method: 'PATCH',
      body: payload,
    }),
  search: (queryOrParams, options = {}) => {
    const params =
      typeof queryOrParams === 'string' ? { q: queryOrParams } : { ...(queryOrParams || {}) };
    return withMockFallback(
      () => api.search.query(params, options),
      withQuery('/search', params)
    );
  },
};
