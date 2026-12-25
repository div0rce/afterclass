import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PolicyPage from './policy/page';

// The legal pages name Afterclass and its own address, never a person or a personal inbox.
const PAGES = ['privacy/page.tsx', 'terms/page.tsx', 'policy/page.tsx'].map((p) => readFileSync(new URL(p, import.meta.url), 'utf8'));

describe('the legal pages', () => {
  it('give hello@afterclass.lol as the only contact', () => {
    for (const page of PAGES) {
      const emails = page.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
      expect(emails.filter((e) => e !== 'hello@afterclass.lol' && !e.startsWith('@'))).toEqual([]);
      expect(page).not.toMatch(/operated by/i);
    }
  });
});

describe('the privacy policy on Blackout', () => {
  it('tells players what is kept of a pick, who sees it and that it goes with the account, on the page and in the doc alike', () => {
    const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8');
    const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    for (const text of [page, doc]) {
      expect(text).toContain('the campus you picked to light, and when');
      expect(text).toContain('Your pick and your window: only you.');
      expect(text).toMatch(/deletes your email address[^;]*the campus you picked in Blackout/);
    }
  });
});

describe('the privacy policy on how the homepage card is chosen (ADR-0023)', () => {
  const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8').replace(/&apos;/g, "'").replace(/&quot;/g, '"');
  const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8');
  const cardItem = (text: string): string => text.split('\n').find((l) => l.includes('choosing at most one card for your homepage')) ?? '';

  it('says an enrolled adult’s offer can follow what other players tapped, not only their own play, on the page and in the doc alike', () => {
    for (const text of [page, doc]) {
      const item = cardItem(text);
      expect(item).not.toMatch(/own play only|by a fixed rule/);
      expect(item).toMatch(/18 or older/);
      expect(item).toMatch(/players at your school in that half followed most often/);
      expect(text).not.toMatch(/depends on whether it has something about your own play to show first;/);
    }
    expect(cardItem(page).replace(/^\s*<li>|<\/li>$/g, '').trim()).toBe(cardItem(doc).replace(/^- /, '').trim());
  });
});

describe('the content policy, on the page and in the doc', () => {
  const html = renderToStaticMarkup(PolicyPage());
  const plain = (text: string): string => text.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/ & /g, ' and ').replace(/\s+/g, ' ').trim();
  const doc = readFileSync(new URL('../../../../../docs/CONTENT_POLICY.md', import.meta.url), 'utf8');

  it('name the same prohibitions, in the same order', () => {
    const section = /## 2\. Prohibited content([\s\S]*?)\n## 3\./.exec(doc)?.[1] ?? '';
    const inDoc = [...section.matchAll(/^- \*\*([^*]+)\*\*/gm)].map((m) => plain(m[1] ?? ''));
    const list = /not allowed<\/h2><ul>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '';
    expect(inDoc.length).toBeGreaterThan(5);
    expect([...list.matchAll(/<li><strong>([^<]+)<\/strong>/g)].map((m) => plain(m[1] ?? ''))).toEqual(inDoc);
  });

  it('say what can happen to an account and how to appeal', () => {
    for (const said of [/suspended/i, /banned/i, /reinstated/i, /freeze the canvas/i, /appeal/i]) expect(plain(html)).toMatch(said);
    expect(html).toContain('href="mailto:hello@afterclass.lol"');
  });

  it('is an Afterclass room written for players: its own marquee, and nothing about our files', () => {
    expect(html).toMatch(/class="ac-marquee"[\s\S]*<h1[^>]*>Content policy<\/h1>/);
    expect(plain(html)).not.toMatch(/repository|\bdocs\/|\.md\b|authoritative|—/);
  });
});
