import api from './index.js';

export const socialService = {
  getFeed: (params) => api.feed.home(params),
  getPopularPosts: (params) => api.feed.popular(params),
  getCommunities: (params) => api.communities.list(params),
  getCommunity: (name) => api.communities.getByName(name),
  createCommunity: (payload) => api.communities.create(payload),
  updateCommunity: (name, payload) => api.communities.update(name, payload),
  joinCommunity: (name) => api.communities.join(name),
  leaveCommunity: (name) => api.communities.leave(name),
  getCommunityPosts: (name, params) => api.communities.listPosts(name, params),
  createPost: (name, payload) => api.communities.createPost(name, payload),
  getPost: (id) => api.posts.getById(id),
  updatePost: (id, payload) => api.posts.update(id, payload),
  deletePost: (id) => api.posts.removeOwn(id),
  moderatorRemovePost: (id, reason) => api.posts.moderatorRemove(id, reason),
  votePost: (id, value) => api.posts.vote(id, value),
  summarizePost: (id) => api.posts.summarize(id),
  getComments: (postId, params, options = {}) => api.comments.listByPost(postId, params, options),
  createComment: (postId, payload) => api.comments.create(postId, payload),
  updateComment: (commentId, content) => api.comments.update(commentId, content),
  deleteComment: (commentId) => api.comments.removeOwn(commentId),
  moderatorRemoveComment: (commentId, reason) => api.comments.moderatorRemove(commentId, reason),
  removeComment: (commentId, reason) => api.comments.moderatorRemove(commentId, reason),
  voteComment: (commentId, value) => api.comments.vote(commentId, value),
  getUserProfile: (username) => api.users.getProfile(username),
  getUserPosts: (username, params) => api.users.listPosts(username, params),
  getUserComments: (username, params) => api.users.listComments(username, params),
  updateMe: (payload) => api.users.updateMe(payload),
  search: (paramsOrQuery, options = {}) =>
    api.search.query(
      typeof paramsOrQuery === 'string' ? { q: paramsOrQuery } : { ...(paramsOrQuery || {}) },
      options
    ),
};
