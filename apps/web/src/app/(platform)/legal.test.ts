import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The legal pages name Afterclass and its own address, never a person or a personal inbox.
const PAGES = ['privacy/page.tsx', 'terms/page.tsx', '../policy/page.tsx'].map((p) => readFileSync(new URL(p, import.meta.url), 'utf8'));

describe('the legal pages', () => {
  it('give hello@afterclass.lol as the only contact', () => {
    for (const page of PAGES) {
      const emails = page.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
      expect(emails.filter((e) => e !== 'hello@afterclass.lol' && !e.startsWith('@'))).toEqual([]);
      expect(page).not.toMatch(/operated by/i);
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
