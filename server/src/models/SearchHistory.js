import mongoose from 'mongoose';

const searchHistorySchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  query: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  searchedAt: {
    type: Date,
    default: Date.now,
  },
});

export const SearchHistory = mongoose.model(
  'SearchHistory',
  searchHistorySchema
);