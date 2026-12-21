import { memo, useId, useMemo } from 'react';
import { renderMarkdown, renderMarkdownPreview } from '../utils/markdown.js';

export const MarkdownPreview = memo(function MarkdownPreview({ text }) {
  return renderMarkdownPreview(text);
});

export function MarkdownHint() {
  return (
    <p className="mt-1 text-[11px] text-hive-muted">
      Markdown works here: **bold**, *italic*, `code`, &gt; quote, - list, [link](https://…)
    </p>
  );
}

function Markdown({ text, links = true, className = '' }) {
  const idPrefix = useId();
  const content = useMemo(() => renderMarkdown(text, { links, idPrefix }), [text, links, idPrefix]);
  return <div className={`markdown ${className}`}>{content}</div>;
}

export default memo(Markdown);
