// apps/web — the things in a room that open the rest of Afterclass (docs/ROOM.md §13, ADR-0058).
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { room as rules } from '@quad/core';
import { rides } from './motion';
import { ROOM_DOORS, LAPTOP_ON, PLACES, doorsAt, doorsOpen, type PlaceId } from './room-doors';
import { DoorList, Flyers, PlaceStrip, SLOTS, saysOf, type PlacesProps } from './room-places';
import { handFull } from './room';
import { Scene } from './room-scene';
import { ROOMS } from './rooms';
import { homeWindow } from './world/draw';
import { PLAIN_HALL } from './world/plain';

const nothing = (): void => undefined;
const art = { type: 'pixels' as const, palette: ['#111111'], rows: ['0'.repeat(48)], foot: [2, 1] as [number, number] };
const desk = { id: LAPTOP_ON, kind: 'furniture' as const, name: 'Dorm Desk', rarity: 'common' as const, art, w: 2, h: 1, how: 'starter' as const };
const home: rules.RoomPicture = { layout: { loft: false, nook: false }, floor: null, wallpaper: null, standing: [{ itemId: LAPTOP_ON, surface: 'floor', x: 5, y: 0, w: 2, h: 1, turn: 0 }], items: [desk] };
const room = (over: Partial<rules.RoomView> = {}): rules.RoomView => ({ ...home, owner: { handle: 'mira' }, mine: true, term: 'Spring 2027', sky: { season: 'winter', light: 'night' }, stamps: [], ...over }) as unknown as rules.RoomView;
const places = (over: Partial<PlacesProps> = {}): PlacesProps => ({ on: { whatsOn: true, home: true }, waiting: { mail: 3, requests: 1 }, open: null, onOpen: nothing, busy: false, ...over });
const things = (html: string): string[] => [...html.matchAll(/<button[^>]*data-place="(\w+)"/g)].map((m) => m[1]!).sort();
const INSIDE: readonly PlaceId[] = ['board', 'laptop', 'window', 'you'];

describe('the things in your room', () => {
  it('are the laptop, the corkboard, the window and you, each a button that says what it opens', () => {
    const html = renderToStaticMarkup(<Scene view={room()} places={places()} />);
    expect(things(html)).toEqual(INSIDE);
    expect(html).toContain('aria-label="Laptop: Shop, Daily, RPS, Mail, 3 unread"');
    expect(html).toContain('aria-label="Window: Friends, Passing, Invite, Shared room, 1 friend request"');
  });

  it('are in the room itself: there is no floor of them under it', () => {
    const storeys = (html: string): string | undefined => /data-storeys="(\d+)"/.exec(html)?.[1];
    const bare = renderToStaticMarkup(<Scene view={room()} />);
    const html = renderToStaticMarkup(<Scene view={room()} places={places()} />);
    expect(storeys(html)).toBe(storeys(bare));
    expect(storeys(html)).toBeDefined();
  });

  it('are only things in anybody else\'s room, and while a piece is in hand', () => {
    expect(things(renderToStaticMarkup(<Scene view={room({ mine: false })} />))).toEqual([]);
    const moving = renderToStaticMarkup(<Scene view={room()} places={places({ busy: true })} onPiece={nothing} />);
    expect(things(moving)).toEqual([]);
    expect(moving).toContain('aria-label="Dorm Desk"'); // the desk is a desk again, to be moved
  });

  it('keep the laptop when the desk is put away', () => {
    const html = renderToStaticMarkup(<Scene view={room({ standing: [] })} places={places()} />);
    expect(things(html)).toEqual(INSIDE);
    expect(html).not.toContain('Dorm Desk');
    // With a piece in hand it is still there to see, only not to press: it and whoever lives there.
    const moving = renderToStaticMarkup(<Scene view={room({ standing: [] })} places={places({ busy: true })} />);
    expect(moving.match(/class="rm-me"/g)).toHaveLength(2);
    expect(things(moving)).toEqual([]);
  });

  it('wear a count only when something waits', () => {
    const counts = (waiting: PlacesProps['waiting']): number => renderToStaticMarkup(<Scene view={room()} places={places({ waiting })} />).split('rp-count').length - 1;
    expect(counts({ mail: 0, requests: 0 })).toBe(0);
    expect(counts({ mail: 3, requests: 0 })).toBe(1);
    expect(counts({ mail: 3, requests: 1 })).toBe(2);
    expect(saysOf('window', doorsAt('window', {}), { mail: 0, requests: 2 })).toMatch(/, 2 friend requests$/);
  });
});

describe('the corkboard', () => {
  it('hangs a flyer in the places no pin has', () => {
    const flyers = (pinned: number[]): number => renderToStaticMarkup(<Flyers on={{ whatsOn: true }} pinned={pinned} />).split('"rp-flyer"').length - 1;
    expect(flyers([])).toBe(doorsAt('board', { whatsOn: true }).length);
    expect(flyers([0, 1, 2, 3])).toBe(2);
    expect(flyers([0, 1, 2, 3, 4, 5])).toBe(0);
    expect(SLOTS).toBe(rules.BOARD_SLOTS);
  });
});

describe('the doors', () => {
  it('each hang on a thing that is there, and every thing has one', () => {
    for (const place of Object.keys(PLACES) as PlaceId[]) expect(doorsAt(place, { whatsOn: true, home: true }).length, place).toBeGreaterThan(0);
    for (const place of INSIDE) expect(doorsAt(place, {}).length, place).toBeGreaterThan(0);
  });

  it('a campus does not have are nowhere', () => {
    expect(doorsOpen({}).filter((d) => d.needs)).toEqual([]);
    const strip = (on: PlacesProps['on']): string => renderToStaticMarkup(<PlaceStrip place="window" on={on} waiting={{ mail: 0, requests: 0 }} onClose={nothing} />);
    expect(strip({})).not.toContain('href="/home"');
    expect(strip({ home: true })).toContain('href="/home"');
  });

  it('are all on the list by name, each page once', () => {
    const html = renderToStaticMarkup(<DoorList on={{ whatsOn: true, home: true }} />);
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect([...hrefs].sort()).toEqual([...new Set(ROOM_DOORS.map((d) => d.href))].sort());
  });

  it('each wear a picture no other door of the same thing wears', () => {
    for (const place of Object.keys(PLACES) as PlaceId[]) {
      const icons = doorsAt(place, { whatsOn: true, home: true }).map((d) => ROOMS[d.room].icon);
      expect(new Set(icons).size, place).toBe(icons.length);
    }
  });
  it('go on a second row when they do not fit, never in under the closing key', () => {
    expect(renderToStaticMarkup(<PlaceStrip place="laptop" on={{}} waiting={{ mail: 0, requests: 0 }} onClose={nothing} />)).toContain('data-wraps=""');
    expect(readFileSync(new URL('./room-places.css', import.meta.url), 'utf8')).toMatch(/\.rm-strip\[data-wraps\] > \.rm-tray \{[^}]*flex-wrap: wrap/);
  });
  it('come back to the room without the bus', () => {
    expect(rides('shop', 'room')).toBe(false);
    expect(rides('feed', 'room')).toBe(true);
    expect(rides('room', 'friends')).toBe(false);
  });
});

describe('a friend on a floor under yours', () => {
  const floors = (lit: boolean): string => renderToStaticMarkup(<Scene view={room({ own: { neighbors: [{ card: { handle: 'ana' }, floor: 1, lit }] } } as unknown as Partial<rules.RoomView>)} />);

  // Jan 1, 2027: the page drew panes of its own over the hall's, in a shape no other window of the building had.
  it('is one face at one of the hall\'s own windows, and the page draws no window', () => {
    const html = floors(true);
    expect(html.match(/class="rm-out-pane"/g)).toHaveLength(1);
    expect(html.match(/class="rm-out-head"/g)).toHaveLength(1);
    const pane = homeWindow(PLAIN_HALL, PLAIN_HALL.floors - 1, 1);
    expect(/class="rm-out-pane" style="([^"]*)"/.exec(html)![1]).toContain(`width:${pane.w - 2}px;height:${pane.h - 2}px`);
    const css = readFileSync(new URL('./room.css', import.meta.url), 'utf8');
    expect(/\.rm-out-pane \{([^}]*)\}/.exec(css)![1]).not.toMatch(/background|border|shadow/);
  });

  it('is a door to their room that says when they played today', () => {
    const door = (lit: boolean): string => /<a [^>]*class="rm-out-home"[^>]*aria-label[^>]*>/.exec(floors(lit))?.[0] ?? '';
    for (const lit of [true, false]) {
      expect(door(lit)).toContain('href="/room/ana"');
      expect(door(lit)).toContain(`aria-label="@ana&#x27;s room, floor 1 under yours${lit ? ', played today' : ''}"`);
      expect(door(lit).includes('data-lit')).toBe(lit);
    }
  });

  it('opens again when the piece in hand has been put away', () => {
    const standing = [{ itemId: 'fur_fern' }];
    expect(handFull(standing, 'fur_fern')).toBe(true);
    expect(handFull([], 'fur_fern')).toBe(false); // tapped on its way out: picked, and not there
    expect(handFull(standing, null)).toBe(false);
  });
});
