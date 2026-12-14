import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import HexAvatar from '../components/HexAvatar.jsx';
import { ClockIcon, FlameIcon, PlusIcon, ShieldIcon, TrophyIcon } from '../components/Icons.jsx';
import PostCard from '../components/PostCard.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { formatCompact, formatJoinDate } from '../utils/formatters.js';

export default function CommunityPage() {
  const { communityName } = useParams();
  const { communities, posts, toggleJoinCommunity } = useHive();
  const [sort, setSort] = useState('hot');

  const hive = communities.find(
    (c) => c.name.toLowerCase() === (communityName || '').toLowerCase()
  );

  const hivePosts = useMemo(() => {
    const filtered = posts.filter(
      (p) => p.community.name.toLowerCase() === (communityName || '').toLowerCase()
    );
    if (sort === 'top') return [...filtered].sort((a, b) => b.score - a.score);
    if (sort === 'hot') {
      return [...filtered].sort(
        (a, b) => b.score + b.commentCount * 3 - (a.score + a.commentCount * 3)
      );
    }
    return [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [posts, communityName, sort]);

  if (!hive) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">Hive h/{communityName} not found</h1>
          <p className="mt-1 text-sm text-hive-muted">
            This hive hasn&apos;t been built yet. You can create it in Explore!
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Link
              to="/explore?create=1"
              className="rounded-full bg-hive-honey px-4 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
            >
              Create h/{communityName}
            </Link>
            <Link
              to="/explore"
              className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-ink hover:bg-hive-recessed"
            >
              Explore Hives
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-5">
      {/* Hive Banner Header */}
      <section className="overflow-hidden rounded-2xl border border-hive-border bg-hive-surface shadow-hive">
        <div className="honeycomb-bg h-28 bg-gradient-to-r from-[#F59E0B]/35 via-[#FFC933]/30 to-[#E07A00]/25 sm:h-36" />
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-5">
          <div className="-mt-8 flex items-end gap-4">
            <div className="rounded-2xl bg-hive-surface p-1.5 shadow-hive">
              <HexAvatar name={hive.name} size="lg" accent={hive.accentColor} />
            </div>
            <div className="pb-0.5">
              <h1 className="text-xl font-extrabold tracking-tight text-hive-ink sm:text-2xl">
                {hive.title}
              </h1>
              <p className="text-xs font-semibold text-hive-muted">
                h/{hive.name} · {formatCompact(hive.memberCount)} bees · Created{' '}
                {formatJoinDate(hive.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to={`/submit?hive=${encodeURIComponent(hive.name)}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-4 py-2 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              <span>Create Post</span>
            </Link>
            <button
              type="button"
              onClick={() => toggleJoinCommunity(hive.name)}
              className={`rounded-full px-5 py-2 text-xs font-bold transition ${
                hive.isMember
                  ? 'border border-hive-border bg-hive-recessed text-hive-ink hover:border-hive-honey hover:text-hive-honey'
                  : 'bg-hive-honey text-[#FFFDF8] hover:bg-hive-honeyHover dark:text-[#1F170E]'
              }`}
            >
              {hive.isMember ? 'Joined' : 'Join Hive'}
            </button>
          </div>
        </div>
      </section>

      {/* Two-column body */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="space-y-4 xl:col-span-8">
          <div className="flex items-center gap-1 rounded-2xl border border-hive-border bg-hive-surface px-3 py-2">
            {[
              { id: 'hot', label: 'Buzzing', icon: FlameIcon },
              { id: 'new', label: 'New', icon: ClockIcon },
              { id: 'top', label: 'Top', icon: TrophyIcon },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSort(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  sort === id
                    ? 'bg-hive-nectar text-hive-honey'
                    : 'text-hive-muted hover:bg-hive-recessed hover:text-hive-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {hivePosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface px-6 py-12 text-center">
              <h2 className="text-base font-bold text-hive-ink">No threads in h/{hive.name} yet</h2>
              <p className="mt-1 text-sm text-hive-muted">
                Kick off the first conversation in this hive.
              </p>
              <Link
                to={`/submit?hive=${encodeURIComponent(hive.name)}`}
                className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
              >
                Write First Post
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {hivePosts.map((post) => (
                <PostCard key={post._id} post={post} hideCommunity />
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-4 xl:col-span-4">
          <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
            <h2 className="text-sm font-extrabold text-hive-ink">About h/{hive.name}</h2>
            <p className="mt-2 text-xs leading-relaxed text-hive-secondary">{hive.description}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-hive-border pt-3.5">
              <div>
                <p className="tabular-nums text-base font-extrabold text-hive-ink">
                  {formatCompact(hive.memberCount)}
                </p>
                <p className="text-[11px] font-medium text-hive-muted">Members</p>
              </div>
              <div>
                <p className="tabular-nums text-base font-extrabold text-hive-ink">
                  {hivePosts.length}
                </p>
                <p className="text-[11px] font-medium text-hive-muted">Threads</p>
              </div>
            </div>
          </div>

          {hive.rules?.length > 0 && (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
              <div className="flex items-center gap-2">
                <ShieldIcon className="h-4 w-4 text-hive-honey" />
                <h2 className="text-sm font-extrabold text-hive-ink">Hive Rules</h2>
              </div>
              <ol className="mt-3 space-y-2.5 text-xs">
                {hive.rules.map((rule, idx) => (
                  <li key={rule.title} className="rounded-xl bg-hive-recessed/60 p-3">
                    <p className="font-bold text-hive-ink">
                      {idx + 1}. {rule.title}
                    </p>
                    {rule.description && (
                      <p className="mt-1 leading-relaxed text-hive-secondary">{rule.description}</p>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {hive.moderators?.length > 0 && (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive">
              <h2 className="text-sm font-extrabold text-hive-ink">Hive Keepers</h2>
              <ul className="mt-3 space-y-2">
                {hive.moderators.map((mod) => (
                  <li key={mod._id}>
                    <Link
                      to={`/u/${mod.username}`}
                      className="flex items-center gap-2.5 rounded-xl p-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed"
                    >
                      <HexAvatar name={mod.username} size="xs" />
                      <span>u/{mod.username}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
