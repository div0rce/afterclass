// The page side of the lock (in-play.tsx): what the quit key draws, and the rules every game's page is held
// to without a browser. The guard's own rules are in in-play-guard.test.ts; the ways out themselves are
// tried in a browser by scripts/e2e-in-play.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GAMES } from '@quad/config';
import { party } from '@quad/core';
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
  it('keeps a key pressed in the question from the game, and lets a key let go through', () => {
    // A key held down when the question comes up is let go inside it. A game that never hears that keeps
    // the key down for the rest of the round (Last Bus, Common Ground, Eyes Down, Drunk Deadline, Space Bus).
    const source = read('in-play.tsx');
    expect(source).toContain("box.addEventListener('keydown', mine);");
    expect(source).not.toContain("'keyup'");
  });
});

describe('every page with a round', () => {
  const locked = pages.filter((page) => /\buseInPlay\(/.test(page.text) && page.name !== 'in-play.tsx');

  it('is one of the games we know of', () => {
    expect(locked.map((page) => page.name).sort()).toEqual(['bus.tsx', 'daily.tsx', 'deadline-game.tsx', 'exam.tsx', 'ground.tsx', 'house.tsx', 'party.tsx', 'rps.tsx', 'sandwich.tsx', 'squirrels.tsx', 'valentine-story.tsx']);
  });

  it('shows a way out of it: a quit key, or a key of its own marked as one', () => {
    for (const page of locked) expect(/<QuitKey\b/.test(page.text) || page.text.includes('data-quit=""'), page.name).toBe(true);
  });

  it('holds a round for every way out it shows: a stage of its own is not left unlocked beside one that is', () => {
    // Not on the List has two stages, a try and a member's own door, and each says it is in play.
    for (const page of locked) {
      const holds = page.text.match(/\buseInPlay\(/g)?.length ?? 0;
      const ways = (page.text.match(/<QuitKey(?![^>]*\baside\b)/g)?.length ?? 0) + (page.text.match(/data-quit=""/g)?.length ?? 0);
      expect([page.name, holds], page.name).toEqual([page.name, ways]);
    }
  });

  it('says what leaving costs in at most eight words, as a sentence', () => {
    const lines = pages.flatMap((page) => costsOf(page.text).map((line) => ({ page: page.name, line })));
    expect(lines.length).toBeGreaterThanOrEqual(14);
    for (const { page, line } of lines) {
      expect(line.split(/\s+/).length, `${page}: ${line}`).toBeLessThanOrEqual(8);
      expect(line, page).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('lets go of a held thumb or key when the question comes up, since the release lands in the question', () => {
    // A page that follows a finger it has captured, or keys held down, is told when the question opens (onAsk).
    const holds = locked.filter((page) => page.text.includes('<QuitKey') && /setPointerCapture\(|addEventListener\('keyup'/.test(page.text));
    expect(holds.map((page) => page.name).sort()).toEqual(['bus.tsx', 'deadline-game.tsx', 'exam.tsx', 'ground.tsx', 'squirrels.tsx']);
    for (const page of holds) expect(page.text, page.name).toMatch(/onAsk=\{/);
  });

  it('coming back to the tab never starts a clock behind the question', () => {
    const pauses = locked.filter((page) => /solo(Ref\.current\?)?\.hold\([^)]*document\.hidden|document\.hidden\) solo/.test(page.text));
    expect(pauses.map((page) => page.name).sort()).toEqual(['bus.tsx', 'exam.tsx', 'sandwich.tsx']);
    for (const page of pauses) {
      expect(page.text, page.name).toMatch(/hold\((document\.hidden \|\| )?asking\.current\)/);
      expect(page.text, page.name).not.toMatch(/hold\(document\.hidden\)/);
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

describe('the browser walk (scripts/e2e-in-play.mjs)', () => {
  const folder = fileURLToPath(new URL('../../../../scripts/in-play/', import.meta.url));
  const files = readdirSync(folder).filter((name) => name.endsWith('.mjs') && !name.startsWith('_'));
  const says = (id: string): { readonly round: boolean; readonly none: boolean } => {
    const text = readFileSync(`${folder}${id}.mjs`, 'utf8');
    return { round: /^export (async function|const) intoPlay\b/m.test(text), none: /^export const NO_ROUND = '[^']+ [^']+ [^']+ [^']+';$/m.test(text) };
  };

  it('has one file for every game in the registry, and none for a game that is not in it', () => {
    expect(files.map((name) => name.slice(0, -4)).sort()).toEqual(GAMES.map((game) => game.id).sort());
  });

  it('each file brings a page into a round, or says in a sentence why the game has none', () => {
    for (const { id } of GAMES) expect([id, says(id).round !== says(id).none], id).toEqual([id, true]);
  });

  it('a head-to-head game is also walked back into its match, and the suite fails one that is not', () => {
    const duels = GAMES.filter((game) => game.cadence === 'duel').map((game) => game.id);
    expect(duels).toContain('squirrels');
    for (const id of duels) expect([id, /^export async function rejoin\(t\) \{$/m.test(readFileSync(`${folder}${id}.mjs`, 'utf8'))], id).toEqual([id, true]);
    const suite = readFileSync(`${folder}../e2e-in-play.mjs`, 'utf8');
    expect(suite).toContain("if (cadence === 'duel') {");
    expect(suite).toMatch(/if \(typeof mod\.rejoin === 'function'\) await mod\.rejoin\(t\);\s+else check\(`\$\{id\}: walks coming back to a match`, false,/);
  });

  it('a head-to-head game’s two screens of time away are photographed: the count, and the lobby of a player back too late', () => {
    const flows = readFileSync(`${folder}../look/in-play.mjs`, 'utf8');
    for (const game of GAMES.filter((each) => each.cadence === 'duel')) {
      // One flow for the game's own page, as a signed-in player: a visitor's practice match has no seat to lose.
      const at = flows.indexOf(`path: '${game.path}',\n    as: 'active',`);
      expect([game.id, at > 0], game.id).toEqual([game.id, true]);
      const flow = flows.slice(at, flows.indexOf('\n  },', at));
      expect(flow, game.id).toMatch(/await shoot\('the connection being got back'\);[\s\S]+await shoot\('back too late'\);/);
      // The seat has really been given up before the connection is let back, by the record and not by a wait.
      expect(flow, game.id).toMatch(/\(await record\(\)\)\.lost === lost/);
    }
  });

  it('a game whose page holds a round is walked into one: it cannot say it has none', () => {
    const byPage: Readonly<Record<string, string>> = { 'bus.tsx': 'bus', 'daily.tsx': 'daily', 'deadline-game.tsx': 'deadline', 'exam.tsx': 'exam', 'ground.tsx': 'ground', 'house.tsx': 'list', 'rps.tsx': 'rps', 'sandwich.tsx': 'sandwich', 'squirrels.tsx': 'squirrels', 'valentine-story.tsx': 'valentine' };
    const held = pages.filter((page) => /\buseInPlay\(/.test(page.text) && !['in-play.tsx', 'party.tsx'].includes(page.name));
    expect(held.map((page) => page.name).sort()).toEqual(Object.keys(byPage).sort());
    for (const id of Object.values(byPage)) expect([id, says(id).round], id).toEqual([id, true]);
    // The room's games are held by the room: all but a night game, which holds nobody.
    for (const [id, game] of Object.entries(party.GAMES)) expect([id, says(id).round], id).toEqual([id, game.night !== true]);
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
    // Back in the middle of a game steps forward onto that one entry again. A second entry is never added:
    // a browser skips every entry of a page that adds to the history by itself.
    expect(here.match(/pushState\(/g)).toHaveLength(1);
    expect(here).toContain('window.history.forward();');
  });

  it('the guard adds one entry for a round and never another: Back is kept by stepping forward', () => {
    const source = read('in-play-guard.ts');
    expect(source.match(/\.pushState\(/g)).toHaveLength(1);
    expect(source).toContain('host.history.forward();');
  });
});
