import { SearchHistory } from '../models/SearchHistory.js';

export async function saveSearch(userId, query) {
  const cleanQuery = query.trim().toLowerCase();

  if (!cleanQuery) return;

  return SearchHistory.findOneAndUpdate(
    { user: userId, query: cleanQuery },
    { $set: { searchedAt: new Date() } },
    { upsert: true, new: true, runValidators: true }
  );
}
export async function getSearchHistory(userId) {
  return SearchHistory.find({ user: userId })
    .sort({ searchedAt: -1 })
    .limit(10)
    .lean();
}
export async function deleteSearch(userId, searchId) {
  return SearchHistory.findOneAndDelete({
    _id: searchId,
    user: userId,
  });
}
export async function clearSearchHistory(userId) {
  return SearchHistory.deleteMany({
    user: userId,
  });
}