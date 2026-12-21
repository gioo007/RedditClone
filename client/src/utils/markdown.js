import { createElement } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

const REMARK_PLUGINS = [remarkGfm, remarkBreaks];
const REHYPE_PLUGINS = [limitDepth, linkMentions];
const MENTION = /(?<![\w/])\/?u\/([a-z0-9_]{3,30})(?!\w)/gi;
const PROFILE_PATH = /^\/u\/\w{3,30}$/;
const NO_MENTIONS_INSIDE = new Set(['a', 'code', 'pre']);
const DEEP_NESTING = /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]))){21}/m;
const MAX_INLINE_MARKS = 2000;
const MAX_DEPTH = 100;
const PREVIEW_LENGTH = 1000;

function MarkdownLink({ node: _node, href, children, ...props }) {
  if (!href) return createElement('span', null, children);
  if (PROFILE_PATH.test(href)) return createElement(Link, { to: href }, children);
  if (href.startsWith('#')) return createElement('a', { ...props, href }, children);
  return createElement(
    'a',
    { ...props, href, target: '_blank', rel: 'noopener noreferrer nofollow ugc' },
    children
  );
}

function ImageAsLink({ src, alt }) {
  return createElement(MarkdownLink, { href: src }, alt || src || 'image');
}

function ImageAsText({ alt }) {
  return alt || 'image';
}

const HEADINGS = { h1: 'h2', h2: 'h3', h3: 'h4', h4: 'h5', h5: 'h6' };
const WITH_LINKS = { ...HEADINGS, a: MarkdownLink, img: ImageAsLink };
const WITHOUT_LINKS = { ...HEADINGS, img: ImageAsText };

export function isSafeToParse(text) {
  if (DEEP_NESTING.test(text)) return false;
  return (text.match(/[*_~[]/g)?.length || 0) <= MAX_INLINE_MARKS;
}

function limitDepth() {
  return (tree) => {
    let level = [tree];
    for (let depth = 0; level.length > 0; depth += 1) {
      if (depth > MAX_DEPTH) throw new Error('Markdown is nested too deeply');
      level = level.flatMap((node) => node.children || []);
    }
  };
}

function splitMentions(value) {
  const nodes = [];
  let end = 0;
  for (const match of value.matchAll(MENTION)) {
    if (match.index > end) nodes.push({ type: 'text', value: value.slice(end, match.index) });
    nodes.push({
      type: 'element',
      tagName: 'a',
      properties: { href: `/u/${match[1].toLowerCase()}` },
      children: [{ type: 'text', value: match[0] }],
    });
    end = match.index + match[0].length;
  }
  if (end < value.length) nodes.push({ type: 'text', value: value.slice(end) });
  return nodes;
}

function linkMentions() {
  const visit = (node) => {
    if (!node.children || NO_MENTIONS_INSIDE.has(node.tagName)) return;
    node.children.forEach(visit);
    node.children = node.children.flatMap((child) =>
      child.type === 'text' ? splitMentions(child.value) : [child]
    );
  };
  return visit;
}

function parse(text, options) {
  if (!isSafeToParse(text)) return null;
  try {
    return ReactMarkdown({
      remarkPlugins: REMARK_PLUGINS,
      rehypePlugins: REHYPE_PLUGINS,
      children: text,
      ...options,
    });
  } catch {
    return null;
  }
}

export function renderMarkdown(text, { links = true, idPrefix = '' } = {}) {
  const source = text || '';
  const rendered = parse(source, {
    components: links ? WITH_LINKS : WITHOUT_LINKS,
    disallowedElements: links ? [] : ['a'],
    unwrapDisallowed: true,
    remarkRehypeOptions: { clobberPrefix: `${idPrefix}-` },
  });
  return rendered ?? createElement('p', { className: 'whitespace-pre-wrap' }, source);
}

export function renderMarkdownPreview(text) {
  const source = (text || '').slice(0, PREVIEW_LENGTH);
  return parse(source, { allowedElements: [], unwrapDisallowed: true }) ?? source;
}
