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
