import { readFileSync, readdirSync } from 'node:fs';
import { GAMES } from '@quad/config';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { gameCover } from './game-cover';
import { NextGame, NextGameView } from './next-game';

const seat = vi.hoisted(() => ({ player: null as { card: { handle: string } } | null }));
vi.mock('./player', () => ({ usePlayer: () => seat }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/bus' }));

const HERE = new URL('./', import.meta.url);
const pages = readdirSync(HERE).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => readFileSync(new URL(f, HERE), 'utf8'));

describe('after a round', () => {
  it('one link to another game: what it is, what is next in it, and its key', () => {
    const html = renderToStaticMarkup(<NextGameView next={{ game: 'exam', name: 'Eyes Down', line: "You haven't sat today's exam.", key: "Play today's", href: '/exam' }} />);
    expect(html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim()).toBe("Eyes Down You haven't sat today's exam. Play");
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="/exam"');
  });

  it('keeps its room while there is nothing to say, so the keys above never move', () => {
    const html = renderToStaticMarkup(<NextGameView next={null} />);
    expect(html).toBe('<p class="ng-next" data-wait="" aria-hidden="true"></p>');
    expect(readFileSync(new URL('next-game.css', HERE), 'utf8')).toMatch(/\.ng-next \{[^}]*min-height: 52px/);
  });

  it('is one player\'s own: another account on the same page starts over, and a visitor is offered nothing', () => {
    const keyOf = (handle: string | null) => {
      seat.player = handle ? { card: { handle } } : null;
      return NextGame({ after: 'bus' })?.key ?? null;
    };
    expect([keyOf('ana'), keyOf('ana'), keyOf('ben'), keyOf(null)]).toEqual(['ana', 'ana', 'ben', null]);
  });

  // The pregame room is left out: its players are still together, and the room picks its next game itself.
  it.each(GAMES.filter((g) => g.path && ['arcade', 'duel', 'pair'].includes(g.cadence ?? '')).map((g) => g.id))('%s offers the next one on its result', (id) => {
    expect(pages.filter((text) => text.includes(`<NextGame after="${id}" />`))).toHaveLength(1);
  });
});

it.each(GAMES.filter((g) => g.path).map((g) => g.id).filter((id) => id !== 'daily'))('%s has a cover for its card in the feed', (id) => {
  expect(gameCover(id, 'A game')).not.toBeNull();
});
it('no cover is made up for a name that is not a game', () => {
  expect([gameCover('constructor', ''), gameCover('nothing', '')]).toEqual([null, null]);
});
