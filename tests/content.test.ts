import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defaultContent } from '../src/lib/content/defaults';
import { contentPayload, contentKey, infoKeys, contentDefinitions } from '../src/lib/content/schema';
import { visibleContent } from '../src/lib/content/visibility';
import { ContentBody } from '../src/components/content-body';
test('bundled FAQ and installation are valid, independently cloned content defaults', () => {
  for (const key of contentKey.options) assert.equal(contentPayload.safeParse(defaultContent(key)).success, true);
  const one = defaultContent('faq'); one.title = 'Changed locally'; assert.notEqual(defaultContent('faq').title, one.title);
});
test('content schema preserves existing anchors, unique IDs and a bounded featured FAQ set', () => {
  const faq = defaultContent('faq'); if (faq.kind !== 'faq') throw new Error();
  for (const invalid of [{ ...faq, items: faq.items.slice(1) }, { ...faq, items: [...faq.items, faq.items[0]] }, { ...faq, items: faq.items.map(item => ({ ...item, featured: false })) }]) assert.equal(contentPayload.safeParse(invalid).success, false);
});

test('long formatted text survives validation and the public renderer discards executable markup', () => {
  const body = defaultContent('offer');
  if (body.kind !== 'article') throw new Error();
  const text = 'Условия договора. '.repeat(7000);
  const saved = contentPayload.parse({ ...body, paragraphs: [text],
    bodyHtml: `<h2>Оферта</h2><p onclick="alert(1)"><strong>${text}</strong></p><script>bad()</script><a href="&#106;avascript:alert(1)">Небезопасная</a><a href="/info/privacy">Политика</a>` });
  if (saved.kind !== 'article') throw new Error();
  const html = renderToStaticMarkup(createElement(ContentBody, { content: saved }));
  assert.ok(html.includes('<h2>Оферта</h2>'));
  assert.ok(html.includes(`<strong>${text}</strong>`));
  assert.ok(html.includes('href="/info/privacy"'));
  assert.doesNotMatch(html, /onclick|javascript:|<script|bad\(\)/);
  assert.equal(renderToStaticMarkup(createElement(ContentBody, { content: visibleContent({ ...saved, bodyHidden: true }) })), '');
});
test('guide links reject script, data, insecure, malformed and credential URLs without throwing', () => {
  const guide = defaultContent('installation'); if (guide.kind !== 'guide') throw new Error();
  for (const url of ['javascript:alert(1)', 'data:text/html,test', 'http://example.test', 'not a URL', 'https://user:pass@example.test']) assert.equal(contentPayload.safeParse({ ...guide, sections: [{ ...guide.sections[0], link: { label: 'Link', url } }] }).success, false);
});
test('public and preview renderer escape raw HTML as text instead of executing it', () => {
  const guide = defaultContent('installation'); if (guide.kind !== 'guide') throw new Error(); guide.sections=[{...guide.sections[0],id:'generic',paragraphs:['<img src=x onerror=alert(1)>']}];
  const html = renderToStaticMarkup(createElement(ContentBody, { content: guide })); assert.equal(html.includes('<img src=x'), false); assert.ok(html.includes('&lt;img'));
  const faq = defaultContent('faq'); if (faq.kind !== 'faq') throw new Error(); faq.items[0].answer = '<script>alert(1)</script>';
  assert.ok(renderToStaticMarkup(createElement(ContentBody, { content: faq })).includes('&lt;script&gt;'));
});

import { infoDefaults } from '../src/lib/content/info-defaults';
test('information pages preserve existing text and resolve to their own public routes', () => {
  for (const key of infoKeys) {
    const body = defaultContent(key); if (body.kind !== 'article') throw new Error();
    assert.equal(body.title, infoDefaults[key].title); assert.equal(body.intro, infoDefaults[key].intro); assert.deepEqual(body.paragraphs, [infoDefaults[key].body]);
    assert.equal(contentDefinitions[key].path, `/info/${key}`);
  }
  assert.equal(contentPayload.safeParse({ kind: 'article', title: 'Title', intro: 'Intro', paragraphs: [] }).success, false);
  const body = defaultContent('about'); if (body.kind !== 'article') throw new Error(); body.paragraphs = ['<script>window.invalid=1</script>'];
  const html = renderToStaticMarkup(createElement(ContentBody, { content: body })); assert.ok(html.includes('&lt;script&gt;')); assert.equal(html.includes('<script>'), false);
});

test('visibility keeps saved blocks intact and filters each public content type', () => {
  const faq = defaultContent('faq');
  const guide = defaultContent('installation');
  const devices = defaultContent('compatibility');
  const article = defaultContent('about');
  if (faq.kind !== 'faq' || guide.kind !== 'guide' || devices.kind !== 'devices' || article.kind !== 'article') throw new Error();

  for (const [content, blocks] of [
    [faq, faq.items],
    [guide, guide.sections],
    [devices, devices.groups],
  ] as const) {
    Object.assign(blocks[0], { hidden: true });
    const saved = contentPayload.parse(content);
    const visible = visibleContent(saved);
    const visibleBlocks = visible.kind === 'faq' ? visible.items : visible.kind === 'guide' ? visible.sections : visible.kind === 'devices' ? visible.groups : [];
    assert.deepEqual(visibleBlocks, blocks.slice(1));
    assert.equal(blocks[0].hidden, true);
  }
  const visibleArticle = visibleContent(contentPayload.parse({ ...article, introHidden: true, bodyHidden: true }));
  assert.equal(visibleArticle.intro, '');
  assert.equal(renderToStaticMarkup(createElement(ContentBody, { content: visibleArticle })), '');
  assert.equal(visibleContent(article).intro, article.intro);
  assert.ok(renderToStaticMarkup(createElement(ContentBody, { content: article })).includes('<p'));
});
