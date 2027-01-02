// What a head-to-head page says of time away (duel-away.tsx, docs/DUELS.md §5): the seconds the seat is
// still held, and the line for a player back too late. The count's own arithmetic is in duel-client.test.ts;
// the page showing both in a real browser is the rejoin walk in scripts/in-play/squirrels.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { duel } from '@quad/core';
import { AWAY_SAID, Away, missedLine, type ReasonLines } from './duel-away';

const dir = fileURLToPath(new URL('.', import.meta.url));
const REASONS: ReasonLines = { empty: ['They ran out of fries.', 'You ran out of fries.'] };
const gone = (seat: duel.Seat, winner: duel.Seat | null, reason: string, away = false) => ({ seat, away, outcome: { winner, reason, at: 40_000 }, rating: { before: 1000, after: 992 } });

describe('a player back too late', () => {
  it('is told how the match ended, in the result’s own words', () => {
    expect(missedLine(gone(0, 1, 'empty'), REASONS)).toBe('You lost that match while you were away. You ran out of fries.');
    expect(missedLine(gone(0, 0, 'empty'), REASONS)).toBe('You won that match while you were away. They ran out of fries.');
    expect(missedLine(gone(1, 1, 'empty'), REASONS)).toBe('You won that match while you were away. They ran out of fries.');
    expect(missedLine(gone(1, null, 'time'), REASONS)).toBe('That match ended level while you were away.');
    // A reason the game has no line for is left out, with no gap where it would have been.
    expect(missedLine(gone(0, 1, 'something new'), REASONS)).toBe('You lost that match while you were away.');
  });

  it('is told it was the ten seconds, in the rule’s own number, and only when it was', () => {
    expect(missedLine(gone(0, 1, 'forfeit', true), REASONS)).toBe(`You were away more than ${duel.AWAY_MS / 1000} seconds. That match is a loss.`);
    expect(duel.AWAY_MS / 1000).toBe(10);
    // Given up by the key and then left before the result: nobody's time ran out, and the line does not say so.
    expect(missedLine(gone(0, 1, 'forfeit', false), REASONS)).toBe('You gave that match up. It is a loss.');
    // The other player's time ran out, or they gave up, while this one was away too.
    expect(missedLine(gone(0, 0, 'forfeit', false), REASONS)).toBe('They walked off while you were away. You win.');
    expect(missedLine(gone(1, 1, 'forfeit', false), REASONS)).toBe('They walked off while you were away. You win.');
  });

  it('is never told less than the result or sold anything: every line says who won and none names a price', () => {
    const lines = ([0, 1] as const).flatMap((seat) =>
      ([0, 1, null] as const).flatMap((winner) => ['empty', 'forfeit', 'time'].flatMap((reason) => [true, false].map((away) => missedLine(gone(seat, winner, reason, away), REASONS)))),
    );
    for (const line of lines) {
      expect(line).toMatch(/\b(?:win|won|loss|lost|level)\b/);
      expect(line).toMatch(/^[A-Z].*\.$/);
      expect(line).not.toMatch(/\$|coin|shop|buy|\s{2}/i);
    }
  });
});

describe('the count while the connection is being got back', () => {
  const shown = (ms: number | null): string => renderToStaticMarkup(<Away className="sq-away" left={() => ms} />);

  it('shows whole seconds rounded up, so the last second reads 1 and only nothing reads 0', () => {
    expect(shown(duel.AWAY_MS)).toBe('<p class="sq-away" data-away="10">Getting the connection back…<b data-look="live" aria-hidden="true">10</b></p>');
    expect(shown(9_001)).toContain('>10</b>');
    expect(shown(9_000)).toContain('>9</b>');
    expect(shown(1)).toContain('>1</b>');
    expect(shown(0)).toContain('data-away="0">Getting the connection back…<b data-look="live" aria-hidden="true">0</b>');
  });

  it('shows no number when the match has none to give', () => {
    expect(shown(null)).toBe('<p class="sq-away">Getting the connection back…</p>');
  });

  it('keeps its words in the look check’s pictures and out of a screen reader’s every second', () => {
    const line = shown(7_000);
    // Only the number moves by itself: marked on the whole line, the words would be painted over with it.
    expect(line.match(/data-look="live"/g)).toHaveLength(1);
    expect(line).toMatch(/^<p class="sq-away" data-away="7">/);
    // A status line that changes each second is read out each second. The page says it once (AWAY_SAID).
    expect(line).not.toMatch(/role="status"|aria-live/);
    expect(line).toContain('<b data-look="live" aria-hidden="true">7</b>');
    expect(AWAY_SAID).toMatch(/^[A-Z].*\.$/);
    expect(AWAY_SAID).not.toMatch(/\d/);
  });
});

describe('every head-to-head page', () => {
  const pages = readdirSync(dir)
    .filter((name) => /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name))
    .map((name) => ({ name, text: readFileSync(`${dir}${name}`, 'utf8') }))
    .filter((page) => /\bnew Duel\(/.test(page.text));

  it('shows the count while it is away and the honest line when it is back too late', () => {
    expect(pages.map((page) => page.name)).toContain('squirrels.tsx');
    for (const page of pages) {
      // The count is the match's own, read each time it is drawn.
      expect(page.text, page.name).toMatch(/<Away\b[^>]*\bleft=\{\(\) => [\w.?]+\.awayLeft\(\) \?\? null\}/);
      // The lobby says what the server said became of the match, and falls back to the plain line without it.
      expect(page.text, page.name).toMatch(/\.gone \? missedLine\([\w.?]+\.gone, \w+\) : 'That match ended while you were away\.'/);
      // And the record is read again, since a match missed changed it as much as one seen to its end.
      expect(page.text, page.name).toMatch(/if \(missed && !missedBefore\.current\) reload\.current\(\);/);
      // The page's one status line, which is there from the start, says the connection is lost: once, with no count.
      expect(page.text, page.name).toMatch(/\.away \? AWAY_SAID : /);
      expect(page.text, page.name).toMatch(/<p className="ac-sr" role="status">\s*\{said\}\s*<\/p>/);
    }
  });

  it('styles the number so the line does not twitch as it counts', () => {
    for (const page of pages) {
      const cls = /<Away\b[^>]*\bclassName="([\w-]+)"/.exec(page.text)?.[1] ?? '';
      expect(cls, page.name).not.toBe('');
      const sheet = readFileSync(`${dir}${page.name.replace(/\.tsx$/, '.css')}`, 'utf8');
      const rule = new RegExp(`\\.${cls} b \\{([^}]*)\\}`).exec(sheet)?.[1] ?? '';
      expect(rule, `${page.name}: .${cls} b`).toMatch(/font-variant-numeric:\s*tabular-nums/);
      expect(rule, `${page.name}: .${cls} b`).toMatch(/min-width:\s*2ch/);
    }
  });
});
