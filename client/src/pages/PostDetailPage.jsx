import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/index.js';
import CommentSection from '../components/comments/CommentSection.jsx';

export default function PostDetailPage() {
  const { id } = useParams();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.posts
      .getById(id)
      .then((res) => {
        if (active) setPost(res.data);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Could not load post');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <Link to="/" className="inline-block text-xs font-semibold text-reddit-blue hover:underline">
        ← Back to Home
      </Link>

      {loading && (
        <div className="rounded border border-reddit-border bg-reddit-surface p-6 text-xs text-reddit-muted">
          Loading post...
        </div>
      )}

      {!loading && error && (
        <div className="rounded border border-reddit-border bg-reddit-surface p-4 text-xs text-red-700">
          {error}
        </div>
      )}

      {!loading && post && (
        <article className="rounded border border-reddit-border bg-reddit-surface p-4">
          <div className="flex items-center gap-1.5 text-xs text-reddit-muted">
            <span className="font-bold text-reddit-ink">r/{post.community?.name}</span>
            <span>•</span>
            <span>Posted by u/{post.author?.username}</span>
          </div>
          <h1 className="mt-1 text-lg font-bold text-reddit-ink">{post.title}</h1>
          {post.content && (
            <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-700">{post.content}</p>
          )}
        </article>
      )}

      {id && <CommentSection postId={id} />}
    </main>
  );
}
