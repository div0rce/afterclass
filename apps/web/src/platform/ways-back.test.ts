import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GAMES } from '@quad/config';
import { arcadeHolds } from './rooms';
import { parentOf, previousPath, stepsBack, wayBack, withCampus } from './ways-back';

/** Every platform page path, as the app directory has it. */
function pages(): string[] {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', '(platform)');
  const found: string[] = [];
  const walk = (dir: string, route: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), `${route}/${entry.name}`);
      else if (entry.name === 'page.tsx') found.push(route || '/');
    }
  };
  walk(root, '');
  return found.sort();
}

describe('parentOf', () => {
  it('shows no way back on the tabs, on You, in the room and on the one-job pages', () => {
    for (const top of ['/', '/arcade', '/feed', '/you', '/room', '/room/mira7', '/home/room', '/signin', '/signin/confirm', '/start']) expect(parentOf(top)).toBeNull();
  });

  it('hangs what the dorm opens off the room', () => {
    for (const door of ['/shop', '/locker', '/scores', '/friends', '/passing', '/guilds', '/events', '/drops', '/achievements', '/invite', '/notifications', '/wrapped', '/home', '/character']) expect(parentOf(door), door).toBe('/room');
  });

  it('hangs the account and a player off You', () => {
    for (const room of ['/settings', '/u/mira7', '/admin', '/ambassadors', '/schools', '/terms']) expect(parentOf(room), room).toBe('/you');
  });

  it('hangs every counter of the shop off the shop', () => {
    for (const aisle of ['/store', '/market', '/workshop', '/plus']) expect(parentOf(aisle), aisle).toBe('/shop');
  });

  it('hangs a game off the arcade', () => {
    for (const game of ['/daily', '/bracket', '/blackout', '/hunt', '/rps', '/valentine', '/squirrels', '/ground', '/list', '/whats-on', '/deadline']) expect(parentOf(game)).toBe('/arcade');
  });

  it('hangs every game of the registry that has a page off the arcade, with its tab lit', () => {
    // Pregame was left out when it was added: its way back led to You, and no tab was lit in it.
    const paged = GAMES.flatMap((g) => (g.path ? [g.path] : []));
    expect(paged.length).toBeGreaterThan(10);
    for (const game of paged) {
      expect(parentOf(game), game).toBe('/arcade');
      expect(arcadeHolds(game), `${game} lights the Arcade tab`).toBe(true);
    }
  });

  it('hangs a party room off the page that starts one', () => {
    expect(parentOf('/party/ZZZZ')).toBe('/party');
    expect(arcadeHolds('/party/ZZZZ')).toBe(true);
  });

  it('hangs one row off its list', () => {
    expect(parentOf('/guilds/night-owls')).toBe('/guilds');
    expect(parentOf('/events/spring-fair')).toBe('/events');
    expect(parentOf('/schools/rutgers')).toBe('/schools');
    expect(parentOf('/rps/abc123')).toBe('/rps');
    expect(parentOf('/d/n0tadr0p0000')).toBe('/drops');
    expect(parentOf('/admin/money')).toBe('/admin');
    expect(parentOf('/admin/events/spring-fair')).toBe('/admin/events');
    expect(parentOf('/admin/events')).toBe('/admin');
    expect(parentOf('/ambassadors/certificate/f26')).toBe('/ambassadors');
    expect(parentOf('/partners/media-kit')).toBe('/partners');
    expect(parentOf('/policy')).toBe('/terms');
  });

  it('gives a screen nobody has placed yet a way back all the same', () => {
    expect(parentOf('/a-room-built-next-week')).toBe('/you');
    expect(parentOf('/a-room-built-next-week/and/deeper')).toBe('/you');
  });

  it('ignores a trailing slash', () => {
    expect(parentOf('/shop/')).toBe('/room');
    expect(parentOf('/you/')).toBeNull();
  });

  it('never sends a screen back to itself, and always to a page that exists', () => {
    const all = pages();
    expect(all.length).toBeGreaterThan(40);
    for (const page of all) {
      const here = page.replace(/\[[^\]]+\]/g, 'x');
      const parent = parentOf(here);
      if (parent === null) continue;
      expect(parent, here).not.toBe(here);
      expect(all, `${here} goes back to ${parent}`).toContain(parent);
    }
  });

  it('ends every chain of ways back at a tab or You', () => {
    for (const page of pages()) {
      let here: string | null = page.replace(/\[[^\]]+\]/g, 'x');
      const seen: string[] = [];
      while (here !== null && parentOf(here) !== null) {
        expect(seen, `a loop through ${here}`).not.toContain(here);
        seen.push(here);
        here = parentOf(here);
      }
      expect(seen.length).toBeLessThan(5);
    }
  });
});

describe('stepsBack', () => {
  it('steps back to the Afterclass screen the player came from', () => {
    expect(stepsBack('/feed', '/scores')).toBe(true);
    expect(stepsBack('/you', '/shop')).toBe(true);
  });

  it('follows the link when there is nowhere inside to step back to', () => {
    expect(stepsBack(null, '/shop')).toBe(false);
    expect(stepsBack('/shop', '/shop')).toBe(false);
  });

  it('never steps back onto sign-in or first run', () => {
    expect(stepsBack('/signin', '/shop')).toBe(false);
    expect(stepsBack('/signin/confirm', '/shop')).toBe(false);
    expect(stepsBack('/start', '/shop')).toBe(false);
  });
});

describe('previousPath', () => {
  const trail = (index: number, urls: readonly (string | null)[]) => ({ currentEntry: { index }, entries: () => urls.map((url) => ({ url })) });

  it('reads the entry before this one', () => {
    expect(previousPath(trail(1, ['https://afterclass.example/you?x=1', 'https://afterclass.example/shop']))).toBe('/you');
  });

  it('is null on the first entry, on a hidden entry and without a trail', () => {
    expect(previousPath(trail(0, ['https://afterclass.example/shop']))).toBeNull();
    expect(previousPath(trail(1, [null, 'https://afterclass.example/shop']))).toBeNull();
    expect(previousPath(undefined)).toBeNull();
    expect(previousPath({ currentEntry: null, entries: () => [] })).toBeNull();
  });
});

describe('withCampus', () => {
  it('carries a visitor’s campus to the parent', () => {
    expect(withCampus('/arcade', '?campus=rutgers&utm_source=daily')).toBe('/arcade?campus=rutgers');
  });

  it('adds nothing when there is none', () => {
    expect(withCampus('/you', '')).toBe('/you');
    expect(withCampus('/you', '?tab=2')).toBe('/you');
  });
});

describe('wayBack', () => {
  /** Press the key until it is gone, on a tab whose history is `paths`: the screens it passes through. */
  const pressed = (paths: readonly string[]): string[] => {
    const history = [...paths];
    const seen: string[] = [];
    for (let presses = 0; presses < 10; presses += 1) {
      const here = history.at(-1) ?? '/';
      const trail = { currentEntry: { index: history.length - 1 }, entries: () => history.map((at) => ({ url: `https://afterclass.example${at}` })) };
      const way = wayBack(here, '', trail);
      if (way === null) return seen;
      history.pop();
      if (way.step === 'up') history.push(way.href);
      seen.push(history.at(-1) ?? '/');
    }
    throw new Error(`still pressing after ${seen.join(', ')}`);
  };

  it('climbs from a screen opened cold, and never comes back down to it', () => {
    expect(pressed(['/guilds/night-owls'])).toEqual(['/guilds', '/room']);
    expect(pressed(['/rps/abc123'])).toEqual(['/rps', '/arcade']);
    expect(pressed(['/admin/events/spring-fair'])).toEqual(['/admin/events', '/admin', '/you']);
  });

  it('gets out of every page, however it was opened, without passing one twice', () => {
    for (const page of pages()) {
      const here = page.replace(/\[[^\]]+\]/g, 'x');
      for (const before of [[], ['/signin'], ['/feed'], ['/you', '/friends']]) {
        const seen = pressed([...before, here]);
        expect(new Set(seen).size, `${[...before, here].join(' > ')} then ${seen.join(' > ')}`).toBe(seen.length);
        expect(seen).not.toContain(here);
      }
    }
  });

  it('steps back to where the player came from, and has nothing to do on a tab', () => {
    expect(pressed(['/feed', '/guilds/night-owls'])).toEqual(['/feed']);
    expect(wayBack('/you', '', undefined)).toBeNull();
  });

  it('comes back from the Terms to the step of first run they were read from', () => {
    for (const from of ['/start', '/signin']) for (const read of ['/terms', '/privacy']) expect(pressed([from, read]).at(0), `${from} > ${read}`).toBe(from);
    // The browser keeps the address of a page left by a full load to itself: it was ours all the same.
    const hidden = { currentEntry: { index: 1 }, entries: () => [{ url: null }, { url: 'https://afterclass.example/terms' }] };
    expect(wayBack('/terms', '', hidden)).toEqual({ step: 'back' });
    // Opened cold, or moved about in by its own links, it goes up like any other.
    expect(wayBack('/terms', '', { currentEntry: { index: 0 }, entries: () => [] })).toEqual({ step: 'up', href: '/you' });
    expect(wayBack('/terms', '', undefined)).toEqual({ step: 'up', href: '/you' });
  });

  it('keeps the campus on the way up', () => {
    expect(wayBack('/daily', '?campus=rutgers', undefined)).toEqual({ step: 'up', href: '/arcade?campus=rutgers' });
  });
});
