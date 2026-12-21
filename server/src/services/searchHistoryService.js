import { SearchHistory } from '../models/SearchHistory.js';

export async function saveSearch(userId, query) {
  const cleanQuery = query.trim().toLowerCase();

  if (!cleanQuery) return;

  const now = new Date();
  try {
    return await SearchHistory.findOneAndUpdate(
      { user: userId, query: cleanQuery },
      { $set: { searchedAt: now } },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      return SearchHistory.findOneAndUpdate(
        { user: userId, query: cleanQuery },
        { $set: { searchedAt: now } },
        { new: true, runValidators: true }
      );
    }
    throw err;
  }
}
export async function getSearchHistory(userId) {
  return SearchHistory.find({ user: userId }).sort({ searchedAt: -1 }).limit(10).lean();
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
