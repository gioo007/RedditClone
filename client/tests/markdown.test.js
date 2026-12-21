import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { renderMarkdown, renderMarkdownPreview } from '../src/utils/markdown.js';

const html = (text, options) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, renderMarkdown(text, options)));
const preview = (text) =>
  renderToStaticMarkup(createElement('p', null, renderMarkdownPreview(text)));

describe('renderMarkdown', () => {
  it('renders common formatting, tables and strikethrough', () => {
    const out = html('**bold** *it* `code` ~~old~~\n\n- one\n- two\n\n|a|b|\n|-|-|\n|1|2|');
    for (const tag of ['strong', 'em', 'code', 'del', 'ul', 'li', 'table', 'td']) {
      assert.match(out, new RegExp(`<${tag}>`));
    }
  });

  it('keeps single line breaks, as older plain-text posts rely on them', () => {
    assert.match(html('one\ntwo'), /one<br\/>\s*two/);
  });

  it('shows raw HTML as text and drops script links', () => {
    const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    assert.doesNotMatch(out, /<script|<img/);
    assert.match(out, /&lt;script&gt;/);
    assert.doesNotMatch(html('[x](javascript:alert(1))'), /javascript:/i);
    assert.doesNotMatch(html('[x](data:text/html,hi)'), /data:/i);
  });

  it('opens links in a new tab without passing on the page or its ranking', () => {
    assert.match(
      html('[site](https://example.com)'),
      /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer nofollow ugc">site<\/a>/
    );
  });

  it('turns images into links, so nothing loads by itself', () => {
    const out = html('![cat](https://example.com/cat.png)');
    assert.doesNotMatch(out, /<img/);
    assert.match(out, /<a href="https:\/\/example\.com\/cat\.png"[^>]*>cat<\/a>/);
  });

  it('can leave links out, for text shown inside another link', () => {
    const out = html('[site](https://example.com) ![cat](https://example.com/c.png)', {
      links: false,
    });
    assert.doesNotMatch(out, /<a|<img/);
    assert.match(out, /site cat/);
  });

  it('starts headings below the page title', () => {
    assert.match(html('# Big'), /<h2>Big<\/h2>/);
  });

  it('handles missing text', () => {
    assert.equal(html(undefined), '');
    assert.equal(preview(null), '<p></p>');
  });
});

describe('mentions', () => {
  it('links u/name and /u/name to the profile, in the same tab', () => {
    assert.equal(
      html('Hi u/Bob_1, (/u/amy)!').replaceAll(' data-discover="true"', ''),
      '<p>Hi <a href="/u/bob_1">u/Bob_1</a>, (<a href="/u/amy">/u/amy</a>)!</p>'
    );
  });

  it('works inside other formatting', () => {
    assert.match(html('**u/bob**\n\n- u/amy'), /<strong><a.*<li><a/s);
  });

  it('leaves code, links, other words and invalid names alone', () => {
    assert.doesNotMatch(html(`\`u/bob\` menu/bob u/ab u/${'a'.repeat(31)}`), /<a/);
    assert.doesNotMatch(html('```\nu/bob\n```'), /<a/);
    assert.equal(html('[u/bob](https://x.com)').match(/<a/g).length, 1);
    assert.equal(html('https://x.app/u/bob').match(/<a/g).length, 1);
  });

  it('stays plain text where links are left out', () => {
    assert.equal(html('Hi u/bob', { links: false }), '<p>Hi u/bob</p>');
    assert.equal(preview('Hi u/bob'), '<p>Hi u/bob</p>');
  });
});

describe('renderMarkdownPreview', () => {
  it('keeps only the words', () => {
    const out = preview('# Title\n\n**Bold** and [link](https://x.com)');
    assert.equal(out.replace(/\s+/g, ' '), '<p>Title Bold and link</p>');
  });
});

describe('hostile Markdown', () => {
  const n = 40000;
  const nestedList = Array.from({ length: 280 }, (_, i) => `${' '.repeat(i)}- a`).join('\n');
  const cases = {
    quotes: '>'.repeat(n),
    lists: '- '.repeat(n / 2),
    numbered: '1. '.repeat(n / 3),
    underscores: `${'_'.repeat(n / 2)}a${'_'.repeat(n / 2)}`,
    'uneven stars': '**a*'.repeat(n / 4),
    'nested emphasis': `${'*a '.repeat(999)}${'a* '.repeat(999)}`,
    'quotes on every line': `${'>'.repeat(20)}a\n`.repeat(n / 22),
    'nested list': nestedList,
    mentions: 'u/bob '.repeat(n / 6),
    brackets: '['.repeat(n),
    'nested brackets': `${'['.repeat(n / 2)}${']'.repeat(n / 2)}`,
  };

  for (const [name, text] of Object.entries(cases)) {
    it(`survives ${name}`, () => {
      const start = performance.now();
      assert.ok(html(text.slice(0, n)).length > 0);
      preview(text);
      assert.ok(performance.now() - start < 2000);
    });
  }
});
