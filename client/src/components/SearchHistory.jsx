import { useEffect, useState } from 'react';
import { searchHistoryApi } from '../api/searchHistoryApi.js';

export default function SearchHistory({ onSelect }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function fetchHistory() {
      try {
        const response = await searchHistoryApi.getAll();

        if (active) {
          setHistory(response.data);
        }
      } catch {
        if (active) {
          setError('Could not load search history.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchHistory();

    return () => {
      active = false;
    };
  }, []);

  async function handleDelete(id) {
    try {
      await searchHistoryApi.remove(id);
      setHistory((prev) => prev.filter((item) => item._id !== id));
      setError('');
    } catch {
      setError('Could not delete search.');
    }
  }

  async function handleClear() {
    try {
      await searchHistoryApi.clear();
      setHistory([]);
      setError('');
    } catch {
      setError('Could not clear history.');
    }
  }

  return (
    <div className="absolute left-0 right-0 top-full z-50 mt-2 rounded-xl border border-hive-border bg-hive-surface p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-hive-ink">
          Recent Searches
        </h3>

        {history.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="text-xs font-bold text-hive-honey hover:underline"
          >
            Clear all
          </button>
        )}
      </div>

      {loading && (
        <p className="text-sm text-hive-muted">Loading...</p>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}

      {!loading && !error && history.length === 0 && (
        <p className="text-sm text-hive-muted">
          No recent searches
        </p>
      )}

      {history.map((item) => (
        <div
          key={item._id}
          className="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-hive-recessed"
        >
          <button
            type="button"
            onClick={() => onSelect(item.query)}
            className="flex-1 truncate text-left text-sm text-hive-ink"
          >
            {item.query}
          </button>

          <button
            type="button"
            onClick={() => handleDelete(item._id)}
            aria-label={`Delete ${item.query}`}
            className="ml-3 text-hive-muted hover:text-red-500"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}