import { apiRequest } from './httpClient.js';

export const searchHistoryApi = {
  save: (query) =>
    apiRequest('/search-history', {
      method: 'POST',
      body: { query },
    }),

  getAll: () =>
    apiRequest('/search-history'),

  remove: (id) =>
    apiRequest(`/search-history/${id}`, {
      method: 'DELETE',
    }),

  clear: () =>
    apiRequest('/search-history', {
      method: 'DELETE',
    }),
};