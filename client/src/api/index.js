import { API_BASE_URL, USE_MOCKS, apiRequest, setAccessToken } from './httpClient.js';

export { API_BASE_URL, USE_MOCKS, apiRequest, setAccessToken };

export const api = {
  health: {
    check: () => apiRequest('/health'),
  },
  auth: {
    register: (payload) => apiRequest('/auth/register', { method: 'POST', body: payload }),
    login: (payload) => apiRequest('/auth/login', { method: 'POST', body: payload }),
    refresh: () => apiRequest('/auth/refresh', { method: 'POST' }),
    me: () => apiRequest('/auth/me'),
    logout: () => apiRequest('/auth/logout', { method: 'POST' }),
  },
  users: {
    getProfile: (username) => apiRequest(`/users/${encodeURIComponent(username)}`),
    updateMe: (payload) => apiRequest('/users/me', { method: 'PATCH', body: payload }),
    listSaved: (params) => apiRequest('/users/me/saved', { params }),
    listSavedIds: () => apiRequest('/users/me/saved/ids'),
    listPosts: (username, params) =>
      apiRequest(`/users/${encodeURIComponent(username)}/posts`, { params }),
    listComments: (username, params) =>
      apiRequest(`/users/${encodeURIComponent(username)}/comments`, { params }),
  },
  communities: {
    list: (params) => apiRequest('/communities', { params }),
    create: (payload) => apiRequest('/communities', { method: 'POST', body: payload }),
    getByName: (name) => apiRequest(`/communities/${encodeURIComponent(name)}`),
    update: (name, payload) =>
      apiRequest(`/communities/${encodeURIComponent(name)}`, { method: 'PATCH', body: payload }),
    join: (name) => apiRequest(`/communities/${encodeURIComponent(name)}/join`, { method: 'POST' }),
    leave: (name) =>
      apiRequest(`/communities/${encodeURIComponent(name)}/leave`, { method: 'POST' }),
    listPosts: (name, params) =>
      apiRequest(`/communities/${encodeURIComponent(name)}/posts`, { params }),
    createPost: (name, payload) =>
      apiRequest(`/communities/${encodeURIComponent(name)}/posts`, {
        method: 'POST',
        body: payload,
      }),
  },
  feed: {
    home: (params) => apiRequest('/feed', { params }),
    popular: (params) => apiRequest('/posts', { params }),
  },
  posts: {
    getById: (id) => apiRequest(`/posts/${id}`),
    update: (id, payload) => apiRequest(`/posts/${id}`, { method: 'PATCH', body: payload }),
    removeOwn: (id) => apiRequest(`/posts/${id}`, { method: 'DELETE' }),
    moderatorRemove: (id, reason) =>
      apiRequest(`/posts/${id}/remove`, { method: 'POST', body: reason ? { reason } : {} }),
    vote: (id, value) => apiRequest(`/posts/${id}/vote`, { method: 'PUT', body: { value } }),
    save: (id) => apiRequest(`/posts/${id}/save`, { method: 'PUT' }),
    unsave: (id) => apiRequest(`/posts/${id}/save`, { method: 'DELETE' }),
    summarize: (id) => apiRequest(`/posts/${id}/summary`, { method: 'POST' }),
  },
  comments: {
    listByPost: (postId, params, options = {}) =>
      apiRequest(`/posts/${postId}/comments`, { params, ...options }),
    create: (postId, payload) =>
      apiRequest(`/posts/${postId}/comments`, { method: 'POST', body: payload }),
    update: (id, content) => apiRequest(`/comments/${id}`, { method: 'PATCH', body: { content } }),
    removeOwn: (id) => apiRequest(`/comments/${id}`, { method: 'DELETE' }),
    moderatorRemove: (id, reason) =>
      apiRequest(`/comments/${id}/remove`, { method: 'POST', body: reason ? { reason } : {} }),
    vote: (id, value) => apiRequest(`/comments/${id}/vote`, { method: 'PUT', body: { value } }),
  },
  search: {
    query: (params, options = {}) => apiRequest('/search', { params, ...options }),
  },
  notifications: {
    list: (params) => apiRequest('/notifications', { params }),
    markRead: (id) => apiRequest(`/notifications/${id}/read`, { method: 'POST' }),
    markAllRead: () => apiRequest('/notifications/read-all', { method: 'POST' }),
  },
  chat: {
    listConversations: (params, options = {}) =>
      apiRequest('/chat/conversations', { params, ...options }),
    findWith: (username) => apiRequest(`/chat/conversations/with/${encodeURIComponent(username)}`),
    getConversation: (id) => apiRequest(`/chat/conversations/${id}`),
    listMessages: (id, params, options = {}) =>
      apiRequest(`/chat/conversations/${id}/messages`, { params, ...options }),
    start: (payload) => apiRequest('/chat/conversations', { method: 'POST', body: payload }),
    send: (id, payload) =>
      apiRequest(`/chat/conversations/${id}/messages`, { method: 'POST', body: payload }),
    image: (id, messageId) => apiRequest(`/chat/conversations/${id}/messages/${messageId}/image`),
    messageInfo: (id, messageId) => apiRequest(`/chat/conversations/${id}/messages/${messageId}`),
    editMessage: (id, messageId, body) =>
      apiRequest(`/chat/conversations/${id}/messages/${messageId}`, {
        method: 'PATCH',
        body: { body },
      }),
    deleteMessage: (id, messageId) =>
      apiRequest(`/chat/conversations/${id}/messages/${messageId}`, { method: 'DELETE' }),
    accept: (id) => apiRequest(`/chat/conversations/${id}/accept`, { method: 'POST' }),
    ignore: (id) => apiRequest(`/chat/conversations/${id}/ignore`, { method: 'POST' }),
    markRead: (id) => apiRequest(`/chat/conversations/${id}/read`, { method: 'POST' }),
    unread: () => apiRequest('/chat/unread'),
    createGroup: (payload) => apiRequest('/chat/groups', { method: 'POST', body: payload }),
    renameGroup: (id, name) =>
      apiRequest(`/chat/groups/${id}`, { method: 'PATCH', body: { name } }),
    invite: (id, usernames) =>
      apiRequest(`/chat/groups/${id}/invites`, { method: 'POST', body: { usernames } }),
    removeMember: (id, userId) =>
      apiRequest(`/chat/groups/${id}/members/${userId}`, { method: 'DELETE' }),
    leaveGroup: (id) => apiRequest(`/chat/groups/${id}/leave`, { method: 'POST' }),
  },
};

export default api;
