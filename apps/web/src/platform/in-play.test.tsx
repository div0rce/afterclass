// The page side of the lock (in-play.tsx): what the quit key draws, and the rules every game's page is held
// to without a browser. The guard's own rules are in in-play-guard.test.ts; the ways out themselves are
// tried in a browser by scripts/e2e-in-play.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuitKey } from './in-play';
import { IN_PLAY } from './in-play-guard';

const dir = fileURLToPath(new URL('.', import.meta.url));
const read = (name: string): string => readFileSync(`${dir}${name}`, 'utf8');
const sources = readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name));
const pages = sources.map((name) => ({ name, text: read(name) }));

/** Every cost line a page gives a quit key, wherever in the `cost` it is written. */
const costsOf = (text: string): string[] => [
  ...[...text.matchAll(/\bcost="([^"]+)"/g)].map((m) => m[1] ?? ''),
  ...[...text.matchAll(/\bcost=\{([^}]*)\}/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((q) => q[1] ?? '')),
];

describe('the quit key', () => {
  it('is one key that says it opens a question, and asks nothing until it is pressed', () => {
    const html = renderToStaticMarkup(<QuitKey className="sq-quit" cost="This match counts as a loss." onQuit={() => undefined} />);
    expect(html).toBe('<button type="button" class="sq-quit" data-quit="" aria-haspopup="dialog">Quit</button>');
  });

  it('wears the game\'s own mark and word: the word is then its name', () => {
    const html = renderToStaticMarkup(
      <QuitKey label="Stop" cost="Tonight's walk starts over." onQuit={() => undefined}>
        <svg />
      </QuitKey>,
    );
    expect(html).toBe('<button type="button" data-quit="" aria-haspopup="dialog" aria-label="Stop"><svg></svg></button>');
    expect(renderToStaticMarkup(<QuitKey label="Give up" cost="This match counts as a loss." onQuit={() => undefined} />)).toContain('>Give up</button>');
  });

  it('can be off, and on a menu of the game\'s own it is not the way out on the screen', () => {
    expect(renderToStaticMarkup(<QuitKey disabled cost="This try ends here." onQuit={() => undefined} />)).toContain(' disabled=""');
    const aside = renderToStaticMarkup(<QuitKey aside label="Leave" cost="You are out of this game." onQuit={() => undefined} />);
    expect(aside).toBe('<button type="button" aria-haspopup="dialog">Leave</button>');
  });

  it('asks in the shell\'s own dialog, with Keep playing first and where the focus lands', () => {
    const source = read('in-play.tsx');
    expect(source).toContain('<dialog ref={dialog} className="ac-dialog" aria-describedby={line} data-quit-ask=""');
    expect(source).toMatch(/data-quit-no="" autoFocus[\s\S]*Keep playing[\s\S]*data-quit-yes=""/);
    // Hung on the shell, so no game's own type and ink reach it, and closed before the game is told to quit.
    expect(source).toContain("document.querySelector('.ac-root') ?? document.body");
    expect(source).toMatch(/dialog\.current\?\.close\(\);\s*onQuit\(\);/);
  });
});

describe('every page with a round', () => {
  const locked = pages.filter((page) => /\buseInPlay\(/.test(page.text) && page.name !== 'in-play.tsx');

  it('is one of the games we know of', () => {
    expect(locked.map((page) => page.name).sort()).toEqual(['bus.tsx', 'daily.tsx', 'deadline-game.tsx', 'exam.tsx', 'ground.tsx', 'house.tsx', 'party.tsx', 'rps.tsx', 'sandwich.tsx', 'squirrels.tsx', 'valentine-ride.tsx']);
  });

  it('shows a way out of it: a quit key, or a key of its own marked as one', () => {
    for (const page of locked) expect(/<QuitKey\b/.test(page.text) || page.text.includes('data-quit=""'), page.name).toBe(true);
  });

  it('says what leaving costs in at most eight words, as a sentence', () => {
    const lines = pages.flatMap((page) => costsOf(page.text).map((line) => ({ page: page.name, line })));
    expect(lines.length).toBeGreaterThanOrEqual(14);
    for (const { page, line } of lines) {
      expect(line.split(/\s+/).length, `${page}: ${line}`).toBeLessThanOrEqual(8);
      expect(line, page).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('has no second way of asking: the old "Sure?" keys are gone', () => {
    for (const page of locked) expect(page.text, page.name).not.toMatch(/Sure\?|quitting/);
  });

  it('a practice round says so in its cost, and a real one says what is lost', () => {
    for (const name of ['squirrels.tsx', 'bus.tsx', 'exam.tsx']) expect(costsOf(read(name)), name).toContain('Practice. It counts nowhere.');
    expect(costsOf(read('squirrels.tsx'))).toContain('This match counts as a loss.');
    expect(costsOf(read('party.tsx'))).toEqual(['The game ends for everyone here.', 'You are out of this game.']);
  });

  it('the party room holds a game by its own rule, so a night game is never locked', () => {
    expect(read('party.tsx')).toContain("useInPlay(heldIn(room.game?.id ?? ''), openMenu);");
  });
});

describe('the lock has one door', () => {
  it('only the guard tells the iPhone app, and only the hook and a game laid over a page reach the guard', () => {
    const tells = pages.filter((page) => /\binPlay\b[^;]*from '\.\/native'/.test(page.text)).map((page) => page.name);
    expect(tells).toEqual(['in-play-guard.ts']);
    const reaches = pages.filter((page) => page.text.includes("from './in-play-guard'")).map((page) => page.name);
    expect(reaches.sort()).toEqual(['daily-here.tsx', 'in-play.tsx']);
  });

  it('no game hides the bars or traps Back for itself', () => {
    for (const page of pages.filter((p) => p.name !== 'in-play-guard.ts')) {
      expect(page.text.includes(IN_PLAY), page.name).toBe(false);
      expect(page.text.includes("'beforeunload'"), page.name).toBe(false);
    }
  });

  it('the site\'s bars step aside on the mark the guard makes, and keep their room', () => {
    expect(IN_PLAY).toBe('data-in-play');
    expect(read('rooms.css')).toMatch(/:root\[data-in-play\] :is\(\.ac-bar, \.ac-tabs, \.ac-foot\) \{\s*visibility: hidden;\s*\}/);
  });

  it('a game laid over a page keeps one history entry: the guard lends Back to it while it is open', () => {
    const here = read('daily-here.tsx');
    // Said inside the tap, before the game under it can start a round, and taken back when it closes.
    expect(here.indexOf('guard.under(true);')).toBeLessThan(here.indexOf('flushSync(() => setOpen(true))'));
    expect(here).toContain('guard.under(false);');
    expect(here).toContain('const close = (): void => quitTo(() => window.history.back());');
  });
});
