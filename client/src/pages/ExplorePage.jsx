import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import HexAvatar from '../components/HexAvatar.jsx';
import { PlusIcon, SearchIcon } from '../components/Icons.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { formatCompact } from '../utils/formatters.js';

export default function ExplorePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { communities, toggleJoinCommunity, createCommunity } = useHive();

  const [filter, setFilter] = useState('');
  const [category, setCategory] = useState('All');
  const [showCreate, setShowCreate] = useState(searchParams.get('create') === '1');

  const [newName, setNewName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState('Technology');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const categories = useMemo(() => {
    const set = new Set(['All']);
    communities.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    return Array.from(set);
  }, [communities]);

  const filteredHives = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return communities.filter((c) => {
      const catMatch = category === 'All' || c.category === category;
      const textMatch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [communities, filter, category]);

  async function handleCreateHive(event) {
    event.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const created = await createCommunity({
        name: newName,
        title: newTitle || newName,
        description: newDesc,
        category: newCategory,
      });
      setNewName('');
      setNewTitle('');
      setNewDesc('');
      setShowCreate(false);
      navigate(`/h/${created.name}`);
    } catch (err) {
      setCreateError(err.message || 'Could not create hive.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-hive-ink">Explore Hives</h1>
          <p className="mt-0.5 text-sm text-hive-muted">
            Discover communities built around shared curiosity, craft, and discussion.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((open) => !open)}
          className="inline-flex items-center gap-1.5 rounded-full bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover dark:text-[#1F170E]"
        >
          <PlusIcon className="h-4 w-4" />
          <span>{showCreate ? 'Close Builder' : 'Create a Hive'}</span>
        </button>
      </div>

      {/* Create Hive Drawer / Card */}
      {showCreate && (
        <form
          onSubmit={handleCreateHive}
          className="space-y-4 rounded-2xl border border-hive-amber/40 bg-hive-surface p-5 shadow-hive"
        >
          <div className="flex items-center gap-3">
            <HexAvatar name={newName || 'NH'} size="md" />
            <div>
              <h2 className="text-base font-extrabold text-hive-ink">Build a New Hive</h2>
              <p className="text-xs text-hive-muted">
                Choose a short lowercase handle (e.g.{' '}
                <code className="font-mono">coffee_craft</code>).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="hive-handle" className="text-xs font-bold text-hive-ink">
                Hive Handle
              </label>
              <div className="mt-1 flex items-center rounded-xl border border-hive-border bg-hive-elevated px-3 focus-within:border-hive-honey">
                <span className="text-sm font-bold text-hive-honey">h/</span>
                <input
                  id="hive-handle"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="honeycraft"
                  className="h-10 w-full bg-transparent pl-1 text-sm text-hive-ink focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="hive-title" className="text-xs font-bold text-hive-ink">
                Display Title
              </label>
              <input
                id="hive-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Honey Craft & Mead"
                className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="hive-desc" className="text-xs font-bold text-hive-ink">
                Description
              </label>
              <input
                id="hive-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="What brings members of this hive together?"
                className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="hive-cat" className="text-xs font-bold text-hive-ink">
                Topic
              </label>
              <select
                id="hive-cat"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
              >
                <option value="Technology">Technology</option>
                <option value="Design">Design</option>
                <option value="Nature">Nature</option>
                <option value="Startups">Startups</option>
                <option value="Culture">Culture</option>
                <option value="Community">Community</option>
              </select>
            </div>
          </div>

          {createError && (
            <p role="alert" className="text-xs font-semibold text-red-600">
              {createError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-full border border-hive-border px-4 py-1.5 text-xs font-bold text-hive-secondary hover:bg-hive-recessed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-full bg-hive-honey px-5 py-1.5 text-xs font-bold text-[#FFFDF8] hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
            >
              {creating ? 'Creating…' : 'Launch Hive'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-hive-muted" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter hives…"
            className="h-9 w-full rounded-full border border-hive-border bg-hive-surface pl-9 pr-3 text-sm text-hive-ink placeholder:text-hive-muted focus:border-hive-honey focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                category === cat
                  ? 'bg-hive-ink text-hive-surface'
                  : 'border border-hive-border bg-hive-surface text-hive-secondary hover:bg-hive-recessed'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Hives Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filteredHives.map((hive) => (
          <article
            key={hive._id}
            className="flex flex-col justify-between rounded-2xl border border-hive-border bg-hive-surface p-5 shadow-hive transition hover:border-hive-borderStrong hover:shadow-hiveHover"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <Link to={`/h/${hive.name}`} className="flex items-center gap-3">
                  <HexAvatar name={hive.name} size="md" accent={hive.accentColor} />
                  <div>
                    <h2 className="text-base font-extrabold text-hive-ink hover:text-hive-honey">
                      h/{hive.name}
                    </h2>
                    <p className="text-xs font-semibold text-hive-muted">{hive.title}</p>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => toggleJoinCommunity(hive.name)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    hive.isMember
                      ? 'border border-hive-border bg-hive-recessed text-hive-ink hover:border-hive-honey hover:text-hive-honey'
                      : 'bg-hive-honey text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]'
                  }`}
                >
                  {hive.isMember ? 'Joined' : 'Join'}
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-hive-secondary">{hive.description}</p>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-hive-border/70 pt-3 text-xs text-hive-muted">
              <span className="tabular-nums font-semibold">
                {formatCompact(hive.memberCount)} members · {hive.postCount} posts
              </span>
              {hive.category && (
                <span className="rounded-full bg-hive-nectar px-2.5 py-0.5 text-[11px] font-bold text-hive-honey">
                  {hive.category}
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
