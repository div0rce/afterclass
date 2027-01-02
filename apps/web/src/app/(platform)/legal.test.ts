import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { household, rides, valentine } from '@quad/core';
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

describe('the line that Afterclass is 18 and over (ADR-0059)', () => {
  const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/&apos;|’/g, "'").replace(/\*\*|<\/?strong>/g, '').replace(/\s+/g, ' ');

  it('is in the Terms, on the page and in the doc alike, with what becomes of an account that said under 18', () => {
    for (const text of [read('terms/page.tsx'), read('../../../../../docs/TERMS.md')]) {
      expect(text).toContain('You must be 18 or older. By using Afterclass, you confirm that you are.');
      expect(text).toContain("We don't ask for your birthday or check your age.");
      expect(text).toContain('An account that told us it was under 18 before this rule keeps the account it has');
      expect(text).toMatch(/ask you to confirm it again at checkout/);
    }
  });

  it('is in the Privacy Policy, with what is kept of it and that it goes with the account', () => {
    for (const text of [read('privacy/page.tsx'), read('../../../../../docs/PRIVACY.md')]) {
      expect(text).toContain('That you went past the line saying Afterclass is for people 18 or older, and when');
      expect(text).toContain('Afterclass is for people 18 or older, at the universities on our list.');
      expect(text).toContain('If you told us then that you are under 18, that answer stands until you change it in settings');
      expect(text).toMatch(/deletes your email address[^;]*when you went past the 18-or-older line/);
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

describe('the privacy policy on houses, clubs and the hall race (ADR-0056)', () => {
  it('says what is kept, that nobody is listed and when it goes, on the page and in the doc alike', () => {
    const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8').replace(/&apos;/g, "'");
    const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    for (const text of [page, doc]) {
      expect(text).toContain('Whoever has the door is never told who you are');
      expect(text).toContain('Everyone at your school sees how many are going, never who.');
      expect(text).toContain('It is off until you turn it on, and you can turn it off at any time');
      expect(text).toMatch(/each try is deleted 30 days after it ended/);
      expect(text).toMatch(/deletes your email address[^;]*your tries at houses, the events you said you were going to, your place in the hall race/);
    }
  });
});

describe('the legal pages on ride share (ADR-0069)', () => {
  const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/&apos;/g, "'").replace(/\\"/g, '"').replace(/\*\*|<\/?strong>/g, '').replace(/\s+/g, ' ');

  it('say in the Terms, on the page and in the doc alike, that we sell no ride, check no driver and that insurance may not cover a rider', () => {
    for (const text of [read('terms/page.tsx'), read('../../../../../docs/TERMS.md')]) {
      expect(text).toContain('Afterclass is not a ride company.');
      expect(text).toContain("We don't check anyone's license, driving record, car or insurance.");
      expect(text).toContain('Their insurance may not cover you if you are hurt.');
      expect(text).toContain('You may take no more than the gas share the app shows.');
    }
  });

  it('say in the Privacy Policy, on the page and in the doc alike, who sees a ride and a car and when each goes', () => {
    for (const text of [read('privacy/page.tsx'), read('../../../../../docs/PRIVACY.md')]) {
      expect(text).toContain('Your car: only people in the ride.');
      expect(text).toContain("We never ask for your home, and we don't track where you are");
      expect(text).toContain(`your car is deleted ${rides.KEEP_CAR_DAYS} days after the ride, and the ride ${rides.KEEP_RIDE_DAYS} days after it`);
      expect(text).toMatch(/deletes your email address[^;]*the rides you were in and your car/);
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

describe('the privacy policy on Valentine (ADR-0036)', () => {
  const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8');
  const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8');
  const line = (text: string, has: string): string => text.split('\n').find((l) => l.includes(has)) ?? '';

  it('says the same on the page as in the doc: what is collected, why, and exactly what a match sees', () => {
    const row = /^\| \*\*Valentine\*\*: (.*) \|$/.exec(line(doc, '| **Valentine**'))?.[1]?.split(' | ') ?? [];
    expect(row).toHaveLength(3);
    expect(line(page, "['Valentine: ")).toBe(`  ['Valentine: ${row.join("', '")}'],`);
    // Who someone is into is collected only if they join, and shown to nobody.
    expect(row[0]).toMatch(/Only if you join: your gender, who you are into/);
    expect(row[1]).toMatch(/never the feed, an ad or an offer/);
    expect(row[2]).toMatch(/Who you are into is shown to nobody/);
    // What a match does see is all there, and the number is the code's own.
    expect(valentine.BOTH_MAX).toBe(3);
    expect(row[2]).toMatch(/your username and character, the contact you chose, how many cards you answered the same and up to three picks you both made/);
    expect(valentine.SPLIT_MIN).toBe(10);
    expect(row[2]).toMatch(/once ten players have answered it/);
  });

  it('says when it is deleted, on the page and in the doc alike, and names it among what a deleted account loses', () => {
    const kept = line(doc, '- **Valentine (').replace(/^- \*\*(.*?)\*\* /, '<li><strong>$1</strong> ');
    expect(line(page, '<li><strong>Valentine (').trim()).toBe(`${kept}</li>`);
    expect(kept).toMatch(/deleted for everyone\. Leaving Valentine deletes yours at once/);
    // The one list item of what deleting an account deletes, however its lines are wrapped.
    for (const text of [page, doc]) expect(text.slice(text.indexOf('Delete your account')).replace(/\s+/g, ' ')).toMatch(/deletes your email address,[^;]* everything you gave to Valentine,[^;]*;/);
  });
});

describe('the privacy policy on the household (ADR-0055)', () => {
  const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8');
  const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8');
  const line = (text: string, has: string): string => text.split('\n').find((l) => l.includes(has)) ?? '';

  it('says the same on the page as in the doc, with the numbers the code keeps to', () => {
    const row = /^\| \*\*(Your household, [^*]*)\*\*: (.*) \|$/.exec(line(doc, '| **Your household'));
    const [what, why, who] = row?.[2]?.split(' | ') ?? [];
    expect(line(page, "['Your household, ")).toBe(`  ['${row?.[1]}: ${what}', '${why}', '${who}'],`);
    expect(what).toMatch(/without the place, time or camera in the file/);
    expect(why).toMatch(/We never move money/);
    const kept = line(doc, '- **Your household:**').replace(/^- \*\*(.*?)\*\* /, '<li><strong>$1</strong> ');
    expect(line(page, '<li><strong>Your household:').trim()).toBe(`${kept}</li>`);
    expect(kept).toContain(`deleted after ${household.PHOTO_KEEP_DAYS} days`);
  });

  it('names it among what a deleted account loses, and says who looks at a photo', () => {
    for (const text of [page, doc]) {
      expect(text.slice(text.indexOf('Delete your account')).replace(/\s+/g, ' ')).toMatch(/deletes your email address,[^;]* your place in a household with your photos and what you paid and owed there,[^;]*;/);
      expect(text).toContain('A photo of a chore may be looked at the same way, on that server only, and only a yes or no is kept with it.');
    }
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

describe("the privacy policy on a shop's register (docs/SPONSORS.md §19)", () => {
  it('says the same on the page as in the doc: what is kept of a sale, and that it is tied to nobody', () => {
    const page = readFileSync(new URL('privacy/page.tsx', import.meta.url), 'utf8');
    const doc = readFileSync(new URL('../../../../../docs/PRIVACY.md', import.meta.url), 'utf8');
    const said = /A shop can let us count its sales from its own register:[^.]*\./;
    expect(said.exec(page)?.[0]).toMatch(/only the number, day and total .* never a customer, card or item, and we do not connect one to you\./);
    expect(said.exec(page)?.[0]).toBe(said.exec(doc)?.[0]);
  });
});

describe('the privacy policy on backups (docs/DISASTER_RECOVERY.md §5a)', () => {
  it('says the same on the page as in the doc: a copy also goes to the operator’s computer, encrypted, and how long data can stay', () => {
    const plain = (path: string): string =>
      readFileSync(new URL(path, import.meta.url), 'utf8').replace(/&rsquo;/g, "'").replace(/\s+/g, ' ');
    const said = /Every couple of days the newest nightly copy is also kept, encrypted,.*?about three weeks[^.]*\./;
    const page = said.exec(plain('privacy/page.tsx'))?.[0];
    expect(page).toMatch(/on the operator's own computer, where only the newest two stay\./);
    expect(page).toMatch(/about three weeks, or longer on that computer while it is off or cannot reach the server\./);
    expect(page).toBe(said.exec(plain('../../../../../docs/PRIVACY.md'))?.[0]);
  });
});
