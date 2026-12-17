import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { socialService } from '../api/socialService.js';
import HexAvatar from '../components/HexAvatar.jsx';
import { CommentIcon, SettingsIcon } from '../components/Icons.jsx';
import PostCard from '../components/PostCard.jsx';
import { useHive } from '../context/HiveContext.jsx';
import { usePreferences } from '../context/PreferencesContext.jsx';
import { formatCompact, formatJoinDate, formatTimeAgo } from '../utils/formatters.js';

export default function ProfilePage() {
  const { username } = useParams();
  const { activeUser, posts, savedPostIds } = useHive();
  const { prefs } = usePreferences();

  const targetUsername = username || activeUser?.username || 'alice_dev';
  const isOwnProfile = activeUser?.username?.toLowerCase() === targetUsername.toLowerCase();

  const [profile, setProfile] = useState(isOwnProfile ? activeUser : null);
  const [userComments, setUserComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('posts');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    Promise.all([
      isOwnProfile
        ? Promise.resolve({ data: activeUser })
        : socialService.getUserProfile(targetUsername).catch(() => null),
      socialService.getUserComments(targetUsername).catch(() => ({ data: [] })),
    ])
      .then(([profileRes, commentsRes]) => {
        if (cancelled) return;
        setProfile(isOwnProfile ? activeUser : profileRes?.data || null);
        setUserComments(commentsRes?.data || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetUsername, isOwnProfile, activeUser]);

  const userPosts = useMemo(
    () => posts.filter((p) => p.author?.username?.toLowerCase() === targetUsername.toLowerCase()),
    [posts, targetUsername]
  );

  const savedPosts = useMemo(() => {
    const savedSet = new Set(savedPostIds);
    return posts.filter((p) => savedSet.has(p._id));
  }, [posts, savedPostIds]);

  const upvotedPosts = useMemo(() => posts.filter((p) => p.userVote === 1), [posts]);

  if (loading && !profile) {
    return (
      <main className="mx-auto max-w-4xl">
        <div className="animate-pulse rounded-2xl border border-hive-border bg-hive-surface p-6">
          <div className="h-28 rounded-xl bg-hive-recessed" />
          <div className="mt-4 h-6 w-48 rounded bg-hive-recessed" />
          <div className="mt-2 h-4 w-72 rounded bg-hive-recessed" />
        </div>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center shadow-hive">
          <h1 className="text-lg font-extrabold text-hive-ink">
            Member u/{targetUsername} not found
          </h1>
          <p className="mt-1 text-sm text-hive-muted">
            Double-check the handle or search HivePost for other members.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
          >
            Return to Feed
          </Link>
        </div>
      </main>
    );
  }

  const postNectar = profile.karma?.post || 0;
  const commentNectar = profile.karma?.comment || 0;
  const showNectar = !isOwnProfile || prefs.privacy.showNectarOnProfile;

  const tabs = [
    { id: 'posts', label: `Posts (${userPosts.length})` },
    { id: 'comments', label: `Comments (${userComments.length})` },
    ...(isOwnProfile
      ? [
          { id: 'saved', label: `Saved (${savedPosts.length})` },
          { id: 'upvoted', label: `Upvoted (${upvotedPosts.length})` },
        ]
      : []),
  ];

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      {/* Profile Header Card */}
      <section className="overflow-hidden rounded-2xl border border-hive-border bg-hive-surface shadow-hive">
        <div
          className="honeycomb-bg h-32 bg-gradient-to-r from-[#FFC933]/40 via-[#F59E0B]/30 to-[#E07A00]/25 bg-cover bg-center sm:h-40"
          style={profile.bannerUrl ? { backgroundImage: `url(${profile.bannerUrl})` } : undefined}
        />

        <div className="px-5 pb-5 sm:px-6">
          <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="rounded-2xl bg-hive-surface p-1.5 shadow-hive">
                <HexAvatar
                  name={profile.displayName || profile.username}
                  src={profile.avatarUrl}
                  size="xl"
                />
              </div>
              <div className="pb-1">
                <h1 className="text-xl font-extrabold tracking-tight text-hive-ink sm:text-2xl">
                  {profile.displayName || profile.username}
                </h1>
                <p className="text-xs font-semibold text-hive-muted">
                  u/{profile.username} · Member since {formatJoinDate(profile.createdAt)}
                </p>
              </div>
            </div>

            {isOwnProfile && (
              <Link
                to="/settings?tab=profile"
                className="inline-flex items-center gap-1.5 rounded-full border border-hive-border bg-hive-surface px-4 py-2 text-xs font-bold text-hive-ink transition hover:border-hive-honey hover:text-hive-honey"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                <span>Edit Profile</span>
              </Link>
            )}
          </div>

          {profile.bio && (
            <p className="mt-4 max-w-[68ch] text-sm leading-relaxed text-hive-secondary">
              {profile.bio}
            </p>
          )}

          {/* Profile Stats */}
          <div className="mt-5 flex flex-wrap gap-6 border-t border-hive-border pt-4">
            {showNectar && (
              <>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-honey">
                    {formatCompact(postNectar + commentNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Total Nectar</p>
                </div>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-ink">
                    {formatCompact(postNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Post Nectar</p>
                </div>
                <div>
                  <p className="tabular-nums text-base font-extrabold text-hive-ink">
                    {formatCompact(commentNectar)}
                  </p>
                  <p className="text-xs text-hive-muted">Comment Nectar</p>
                </div>
              </>
            )}
            <div>
              <p className="tabular-nums text-base font-extrabold text-hive-ink">
                {userPosts.length}
              </p>
              <p className="text-xs text-hive-muted">Posts</p>
            </div>
            <div>
              <p className="tabular-nums text-base font-extrabold text-hive-ink">
                {userComments.length}
              </p>
              <p className="text-xs text-hive-muted">Comments</p>
            </div>
          </div>
        </div>
      </section>

      {/* Activity Tabs */}
      <div
        className="flex flex-wrap gap-1 rounded-2xl border border-hive-border bg-hive-surface p-1.5"
        role="tablist"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === item.id
                ? 'bg-hive-nectar text-hive-honey'
                : 'text-hive-muted hover:bg-hive-recessed hover:text-hive-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'posts' && (
        <div className="space-y-3">
          {userPosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No posts published yet</p>
              {isOwnProfile && (
                <Link
                  to="/submit"
                  className="mt-4 inline-block rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] dark:text-[#1F170E]"
                >
                  Create Your First Post
                </Link>
              )}
            </div>
          ) : (
            userPosts.map((post) => <PostCard key={post._id} post={post} />)
          )}
        </div>
      )}

      {tab === 'comments' && (
        <div className="space-y-3">
          {userComments.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No comments yet</p>
            </div>
          ) : (
            userComments.map((comment) => (
              <Link
                key={comment._id}
                to={`/post/${comment.post}`}
                className="block rounded-2xl border border-hive-border bg-hive-surface p-4 shadow-hive transition hover:border-hive-borderStrong"
              >
                <div className="flex items-center gap-2 text-xs text-hive-muted">
                  <CommentIcon className="h-3.5 w-3.5 text-hive-honey" />
                  <span className="font-bold text-hive-ink">
                    h/{comment.communityName || 'hive'}
                  </span>
                  <span>·</span>
                  <span className="truncate">{comment.postTitle || 'Thread'}</span>
                  <span>·</span>
                  <time>{formatTimeAgo(comment.createdAt)}</time>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-hive-secondary">
                  {comment.content}
                </p>
                <p className="mt-2 tabular-nums text-xs font-bold text-hive-honey">
                  {comment.score} nectar
                </p>
              </Link>
            ))
          )}
        </div>
      )}

      {tab === 'saved' && isOwnProfile && (
        <div className="space-y-3">
          {savedPosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No saved posts yet</p>
              <p className="mt-1 text-xs text-hive-muted">
                Bookmark threads from your feed to find them here.
              </p>
            </div>
          ) : (
            savedPosts.map((post) => <PostCard key={post._id} post={post} />)
          )}
        </div>
      )}

      {tab === 'upvoted' && isOwnProfile && (
        <div className="space-y-3">
          {upvotedPosts.length === 0 ? (
            <div className="rounded-2xl border border-hive-border bg-hive-surface p-10 text-center">
              <p className="text-sm font-bold text-hive-ink">No upvoted posts yet</p>
            </div>
          ) : (
            upvotedPosts.map((post) => <PostCard key={post._id} post={post} />)
          )}
        </div>
      )}
    </main>
  );
}
