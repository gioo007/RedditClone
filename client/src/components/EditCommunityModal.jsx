import { useEffect, useState } from 'react';
import { useHive } from '../context/HiveContext.jsx';
import { CloseIcon, PlusIcon, ShieldIcon, TrashIcon } from './Icons.jsx';

function isOptionalHttpUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function EditCommunityModal({ community, onClose, onSaved }) {
  const { updateCommunity } = useHive();
  const [title, setTitle] = useState(community.title || '');
  const [description, setDescription] = useState(community.description || '');
  const [iconUrl, setIconUrl] = useState(community.iconUrl || '');
  const [bannerUrl, setBannerUrl] = useState(community.bannerUrl || '');
  const [rules, setRules] = useState(() =>
    (community.rules || []).map((rule, idx) => ({
      id: `rule-${idx}-${Date.now()}`,
      title: rule.title || '',
      description: rule.description || '',
    }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  function addRule() {
    setRules((prev) => [
      ...prev,
      { id: `rule-new-${Date.now()}-${Math.random()}`, title: '', description: '' },
    ]);
  }

  function updateRule(id, field, value) {
    setRules((prev) => prev.map((rule) => (rule.id === id ? { ...rule, [field]: value } : rule)));
  }

  function removeRule(id) {
    setRules((prev) => prev.filter((rule) => rule.id !== id));
  }

  function moveRule(index, direction) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= rules.length) return;
    setRules((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Community display title is required.');
      return;
    }
    if (!isOptionalHttpUrl(iconUrl)) {
      setError('Icon URL must be a valid http:// or https:// address.');
      return;
    }
    if (!isOptionalHttpUrl(bannerUrl)) {
      setError('Banner URL must be a valid http:// or https:// address.');
      return;
    }

    const cleanedRules = [];
    for (let i = 0; i < rules.length; i += 1) {
      const ruleTitle = rules[i].title.trim();
      const ruleDesc = rules[i].description.trim();
      if (!ruleTitle && !ruleDesc) continue;
      if (!ruleTitle) {
        setError(`Rule #${i + 1} needs a title.`);
        return;
      }
      cleanedRules.push({ title: ruleTitle, description: ruleDesc });
    }

    setSaving(true);
    try {
      const updated = await updateCommunity(community.name, {
        title: trimmedTitle,
        description: description.trim(),
        iconUrl: iconUrl.trim(),
        bannerUrl: bannerUrl.trim(),
        rules: cleanedRules,
      });
      onSaved?.(updated);
      onClose();
    } catch (err) {
      const firstDetail = err?.details?.[0];
      setError(
        firstDetail
          ? `${firstDetail.field ? `${firstDetail.field}: ` : ''}${firstDetail.message}`
          : err?.message || 'Could not update community settings.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-community-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-2xl border border-hive-border bg-hive-surface shadow-hivePop"
      >
        <div className="flex items-start justify-between gap-3 border-b border-hive-border px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-hive-nectar text-hive-honey">
              <ShieldIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 id="edit-community-title" className="text-base font-extrabold text-hive-ink">
                Moderate h/{community.name}
              </h2>
              <p className="text-xs text-hive-muted">
                Update community details, branding URLs, and member rules.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close community settings modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-hive-muted transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="mod-comm-title" className="text-xs font-bold text-hive-ink">
                Display Title
              </label>
              <span className="tabular-nums text-[11px] text-hive-muted">{title.length}/100</span>
            </div>
            <input
              id="mod-comm-title"
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3.5 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="mod-comm-desc" className="text-xs font-bold text-hive-ink">
                Description
              </label>
              <span className="tabular-nums text-[11px] text-hive-muted">
                {description.length}/500
              </span>
            </div>
            <textarea
              id="mod-comm-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this hive about?"
              className="mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated p-3 text-sm leading-relaxed text-hive-ink focus:border-hive-honey focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mod-comm-icon" className="text-xs font-bold text-hive-ink">
                Icon Image URL
              </label>
              <input
                id="mod-comm-icon"
                type="url"
                value={iconUrl}
                onChange={(e) => setIconUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="mod-comm-banner" className="text-xs font-bold text-hive-ink">
                Banner Image URL
              </label>
              <input
                id="mod-comm-banner"
                type="url"
                value={bannerUrl}
                onChange={(e) => setBannerUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 h-10 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 text-sm text-hive-ink focus:border-hive-honey focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-hive-border pt-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-hive-ink">Hive Rules</h3>
                <p className="text-xs text-hive-muted">
                  Clear guidelines shown in the community sidebar.
                </p>
              </div>
              <button
                type="button"
                onClick={addRule}
                className="inline-flex items-center gap-1 rounded-full border border-hive-border bg-hive-surface px-3 py-1.5 text-xs font-bold text-hive-ink transition hover:border-hive-honey hover:text-hive-honey"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>Add Rule</span>
              </button>
            </div>

            {rules.length === 0 ? (
              <p className="rounded-xl border border-dashed border-hive-border p-4 text-center text-xs text-hive-muted">
                No rules configured yet. Click &ldquo;Add Rule&rdquo; to set expectations for
                members.
              </p>
            ) : (
              <div className="space-y-3">
                {rules.map((rule, index) => (
                  <div
                    key={rule.id}
                    className="space-y-2 rounded-xl border border-hive-border bg-hive-recessed/45 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-hive-honey">
                        Rule {index + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveRule(index, -1)}
                          disabled={index === 0}
                          aria-label={`Move rule ${index + 1} up`}
                          className="rounded-lg border border-hive-border bg-hive-surface px-2 py-0.5 text-[11px] font-bold text-hive-secondary transition hover:text-hive-ink disabled:opacity-40"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRule(index, 1)}
                          disabled={index === rules.length - 1}
                          aria-label={`Move rule ${index + 1} down`}
                          className="rounded-lg border border-hive-border bg-hive-surface px-2 py-0.5 text-[11px] font-bold text-hive-secondary transition hover:text-hive-ink disabled:opacity-40"
                        >
                          Down
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRule(rule.id)}
                          aria-label={`Remove rule ${index + 1}`}
                          className="rounded-lg p-1 text-hive-muted transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      maxLength={100}
                      value={rule.title}
                      onChange={(e) => updateRule(rule.id, 'title', e.target.value)}
                      placeholder="Rule title (e.g., Be civil and constructive)"
                      className="h-9 w-full rounded-lg border border-hive-border bg-hive-elevated px-3 text-xs font-semibold text-hive-ink focus:border-hive-honey focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={rule.description}
                      onChange={(e) => updateRule(rule.id, 'description', e.target.value)}
                      placeholder="Optional explanation or examples…"
                      className="w-full rounded-lg border border-hive-border bg-hive-elevated p-2.5 text-xs text-hive-ink focus:border-hive-honey focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-hive-border px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-full border border-hive-border px-4 py-2 text-xs font-bold text-hive-secondary transition hover:bg-hive-recessed hover:text-hive-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-hive-honey px-5 py-2 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
          >
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
