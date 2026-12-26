// The iPhone app draws Quad itself (docs/IOS.md §1e). It gets the palette, the color words, the art and the
// notes from here, and a list of the site's own answers to hold its rules to: CI asks the same questions in Swift
// (apps/ios/Checks/QuadChecks.swift). After changing one of Quad's rules, words or colors, run
// `npx vitest run src/platform/native-quad.test.ts -u` in apps/web, then bring QuadRules.swift in line.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gameplay, type domain, type dto, type platform, type ws } from '@quad/core';
import { COLOR_WORDS, CUSTOM_COLOR_OFFSET, PALETTES, colorHexForValue, colorNameForValue } from '@quad/config';
import { describe, expect, it } from 'vitest';
import { DROPPER } from '@/canvas/color-mixer';
import { formatCountdown } from '@/canvas/cooldown';
import { armedRect, banner, batteryLabel, jumpTarget, pipFills, placedMessage, refillProgress, refreshAt, REFUSALS, shieldAt, turn, type Game } from '@/canvas/game';
import { HowItWorks, SLOT_ART } from '@/canvas/game-hud';
import { crispCell, fitCell, maxZoom, restAt, tagSpot, type Pads } from '@/canvas/gestures';
import { landingAt } from '@/canvas/landing';
import { along, hexToHsv, hsvToHex, shadeAt, turnHue, type Hsv } from '@/canvas/mixer';
import { placementStatusMessage, placeState } from '@/canvas/placement';
import { QUAD_TUTORIAL_STEPS, QUAD_TUTORIAL_VERSION, practicePlace, prepare } from '@/canvas/quad-tutorial';
import { reportStatusMessage } from '@/canvas/report-client';
import { NOTES } from '@/canvas/sound';
import { CHEER_MS, newestUnlock, toCheer } from './cheer';
import { liveLine } from './live';
import { routePage } from './routes';

/** The same numbers every run, so a changed answer is the only thing that changes the file. */
let seed = 1225;
const roll = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;
const upTo = (n: number): number => Math.floor(roll() * n);

const T = 1_800_000_000_000;

/** An unlock's notice, `ago` before now: what the flash on the board is made from. */
const note = (id: string, ago: number, more: Partial<platform.NotificationEntry> = {}): platform.NotificationEntry => ({ id, type: 'achievement', at: new Date(T - ago).toISOString(), read: false, data: { name: `Medal ${id}`, tickets: 25 }, line: { room: 'achievements', text: '', href: '/achievements' }, ...more });
const NOTES_READ: readonly (readonly platform.NotificationEntry[])[] = [
  [],
  [note('a', 1000)],
  [note('new', 30_000), note('edge', 120_000), note('old', 3_600_000)],
  [note('e', 1000), note('d', 2000), note('c', 3000), note('b', 4000), note('a', 5000)],
  [note('read', 1000, { read: true }), note('friend', 500, { type: 'friend.request', data: {} }), note('mine', 2000)],
  // A notice may carry no name, no payout, or something else under either.
  [note('bare', 1000, { data: {} }), note('odd', 2000, { data: { name: 7, tickets: null } }), note('less', 3000, { data: { name: 'Less', tickets: -5 } })],
  [note('friend', 500, { type: 'friend.request', data: { name: 'Sam' } })],
];
const cheers = (): unknown[] =>
  NOTES_READ.flatMap((items) => [null, T - 3500, T - 1000, T + 1].map((mark) => ({ items, mark, now: T, due: toCheer(items, mark, T), newest: newestUnlock(items) })));

const { DEFAULT_RULES, PLAIN_RULES } = gameplay;
const event = (kind: gameplay.EventKind, from: number, until: number, more: Partial<gameplay.GameEvent> = {}): gameplay.GameEvent => ({ id: `${kind}:${from}`, kind, source: 'schedule', announcedAt: T + from - 60_000, startsAt: T + from, endsAt: T + until, ...more });
const me = (charges: number, refills: readonly (readonly [number, number])[], more: Partial<gameplay.PlayerView> = {}): gameplay.PlayerView => ({
  charges,
  cap: 3,
  refills: refills.map(([from, until]) => ({ from: T + from, until: T + until })),
  nextChargeAt: refills[0] ? T + refills[0][1] : null,
  fullAt: refills.at(-1) ? T + refills.at(-1)![1] : null,
  powerups: [],
  progress: 4,
  freeAt: null,
  rally: false,
  ...more,
});
const game = (more: Partial<Game> = {}): Game => ({ now: T, canvasId: 'c1', rules: DEFAULT_RULES, cooldownMs: 300_000, events: [], shields: [], ...more });

const zone = { x: 8, y: 8, w: 16, h: 16 };
const frenzy = event('frenzy', -30_000, 90_000, { freeEverySec: 30 });
const GAMES: readonly Game[] = [
  game(),
  game({ me: me(3, []) }),
  game({ me: me(1, [[-60_000, 240_000], [-20_000, 280_000]], { powerups: ['burst', 'shield'] }) }),
  game({ me: me(0, [[-290_000, 10_000], [-60_000, 240_000], [-1000, 299_000]], { powerups: ['second_wind'], rally: true }) }),
  game({ me: me(0, [[-290_000, 10_000]], { cap: 1 }), rules: PLAIN_RULES, cooldownMs: 90_000 }),
  // The battery was made smaller than what is already on its way back.
  game({ me: me(0, [[-290_000, 10_000], [-60_000, 240_000], [-1000, 299_000]], { cap: 2 }) }),
  game({ me: me(0, [[0, 0]]) }),
  game({ me: me(0, [[-60_000, 240_000]]), events: [event('land_rush', -10_000, 200_000, { zone })] }),
  game({ me: me(0, [[-60_000, 240_000]]), events: [event('land_rush', 20_000, 200_000, { zone: null })] }),
  game({ me: me(0, [[-60_000, 240_000]], { freeAt: T + 12_000 }), events: [frenzy] }),
  game({ me: me(0, [[-60_000, 240_000]]), events: [frenzy, event('finale', -600_000, 90_000, { refillFactor: 0.5, major: true })] }),
  game({ me: me(2, [[-60_000, 240_000]], { freeAt: T - 1 }), events: [frenzy] }),
  game({ events: [event('power_hour', -60_000, 3_000_000, { refillFactor: 0.3 }), event('supply_drop', -5000, 100_000)] }),
  game({ events: [event('power_hour', 30_000, 3_000_000, { refillFactor: 0.5 }), event('supply_drop', 50_000, 100_000)] }),
  game({ events: [event('power_hour', -60_000, 3_000_000, { refillFactor: 1 })] }),
  game({ me: me(0, []), shields: [{ id: 's1', x: 2, y: 3, w: 8, h: 8, endsAt: T + 90_000 }, { id: 's2', x: 20, y: 20, w: 8, h: 8, endsAt: T - 5 }] }),
  game({ rules: { ...DEFAULT_RULES, powerups: { ...DEFAULT_RULES.powerups, holdMax: 1, burst: { ...DEFAULT_RULES.powerups.burst, enabled: false }, shield: { ...DEFAULT_RULES.powerups.shield, size: 5, durationSec: 90, maxAreaPct: 2.5 } }, rally: { enabled: true, capBonus: 0, refillFactor: 0.93 }, events: { ...DEFAULT_RULES.events, finale: { ...DEFAULT_RULES.events.finale, enabled: false }, powerHour: { ...DEFAULT_RULES.events.powerHour, refillFactor: 0.3 } } } }),
];
const CELLS: readonly (gameplay.Cell | null)[] = [null, { x: 0, y: 0 }, { x: 9, y: 9 }, { x: 24, y: 8 }, { x: 39, y: 29 }];
const BOARD = { width: 40, height: 30 };

/** Everything the screen asks of a game, at a few moments and on a few cells. */
const games = (): object[] =>
  GAMES.map((g) => ({
    game: g,
    told: told(g),
    at: [T, T + 9999, T + 10_000, T + 31_000, T + 95_000, T + 300_000].map((now) => ({
      now,
      banner: banner(g.events, now),
      refresh: refreshAt(g, now),
      ...(g.me ? { pips: pipFills(g.me, now), refill: refillProgress(g.me, now), battery: batteryLabel(g.me, now) } : {}),
      cells: CELLS.map((cell) => ({
        cell,
        turn: turn(g, cell, now),
        burst: turn(g, cell, now, true),
        shield: shieldAt(g.shields, cell, now)?.id ?? null,
        reach: gameplay.POWERUP_KINDS.map((kind) => armedRect(g, kind, cell, BOARD.width, BOARD.height)),
      })),
    })),
  }));

/** The rules sheet as the site shows it: each heading, its words, and the lines under it. */
function told(g: Game): object[] {
  const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const html = renderToStaticMarkup(createElement(HowItWorks, { game: g })).replace(/<!-- -->/g, '');
  return html.split('<h3>').slice(1).map((part) => ({
    title: text(part.split('</h3>')[0]!),
    text: text(/<p>(.*?)<\/p>/s.exec(part)?.[1] ?? ''),
    lines: [...part.matchAll(/<li><b>(.*?)<\/b>:?(.*?)<\/li>/gs)].map((m) => ({ name: text(m[1]!), text: text(m[2]!) })),
  }));
}

const PADS: readonly Pads[] = [{ top: 0, right: 0, bottom: 0 }, { top: 115, right: 0, bottom: 72 }, { top: 155, right: 0, bottom: 72 }];
const STAGES = [[390, 640], [375, 470], [320, 380], [430, 720], [390, 90]] as const;

const fits = (): object[] =>
  STAGES.flatMap(([w, h]) =>
    [[40, 30], [64, 64], [100, 100], [256, 256], [20, 200]].flatMap(([cols, rows]) =>
      PADS.map((pads) => {
        const cell = fitCell(w - 24, h - 24, cols!, rows!, pads);
        const crisp = crispCell(cell, 3);
        return { w, h, cols, rows, pads, cell, crisp, closest: maxZoom(crisp), left: restAt(w, cols! * crisp, 0, pads.right), top: restAt(h, rows! * crisp, pads.top, pads.bottom) };
      }),
    ),
  );

const spots = (): object[] =>
  Array.from({ length: 160 }, () => {
    const [w, h] = STAGES[upTo(STAGES.length)]!;
    const pads = PADS[upTo(PADS.length)]!;
    const cell = { middle: upTo(w + 60) - 30, top: upTo(h + 80) - 50, height: 4 + upTo(120) };
    const spot = tagSpot(cell, w, h, pads);
    return { w, h, pads, ...cell, spot: spot && { above: spot.side === 'above', left: spot.left, width: spot.width, tail: spot.tail, edge: spot.edge, tallest: spot.maxHeight, brief: spot.brief } };
  });

const num = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const names = (): object[] => {
  const values = [...PALETTES[0]!.colors.map((c) => c.index), 77, CUSTOM_COLOR_OFFSET, CUSTOM_COLOR_OFFSET + 0xffffff, ...COLOR_WORDS.map(([, hex]) => CUSTOM_COLOR_OFFSET + num(hex)), ...Array.from({ length: 500 }, () => CUSTOM_COLOR_OFFSET + upTo(0x1000000))];
  return values.map((value) => ({ value, name: colorNameForValue('default', value), rgb: num(colorHexForValue('default', value, '#F4F4F4')) }));
};

const mixes = (): object[] => {
  let was: Hsv = { h: 210, s: 40, v: 40 };
  return ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#FF00FE', ...Array.from({ length: 200 }, () => `#${upTo(0x1000000).toString(16).padStart(6, '0').toUpperCase()}`)].map((hex) => {
    const mix = hexToHsv(hex, was);
    const [hue, x, y, at, length] = [roll() * 380 - 10, roll() * 1.2 - 0.1, roll() * 1.2 - 0.1, upTo(400) - 20, 100 + upTo(300)];
    const turned = turnHue(mix, hue);
    const shaded = shadeAt(mix, x, y);
    const line = { rgb: num(hex), was, mix, back: num(hsvToHex(mix)), hue, turned, turnedRgb: num(hsvToHex(turned)), x, y, shaded, shadedRgb: num(hsvToHex(shaded)), at, length, along: along(at, length) };
    was = mix;
    return line;
  });
};

const landings = (): object[] => [true, false].flatMap((dropped) => Array.from({ length: 80 }, (_, i) => ({ ms: i * 8 - 8, dropped, frame: landingAt(i * 8 - 8, dropped) })));

const steps = (): object[] =>
  (['loading', 'ready', 'error'] as const).flatMap((load) =>
    Array.from({ length: 64 }, (_, bits) => {
      const on = (bit: number): boolean => (bits & (1 << bit)) !== 0;
      const s = { load, signedOut: on(0), submitting: on(1), cooldownMs: on(2) ? 900 : 0, hasCell: on(3), hasColor: on(4), blocked: on(5) };
      return { ...s, step: placeState(s) };
    }),
  );

const extra = (free: boolean, earned: readonly gameplay.PowerupKind[], lost: readonly gameplay.PowerupKind[]): gameplay.PlacementGame => ({ free, earned, lost });
const said = (): object[] =>
  ([[1, undefined], [1, extra(false, [], [])], [1, extra(true, [], [])], [9, extra(false, ['burst'], [])], [1, extra(false, ['second_wind', 'shield'], ['burst'])]] as const).map(([cells, more]) => ({ cells, ...(more ? { game: more } : {}), text: placedMessage(cells, more) }));

/** Practice rounds, press by press: each lesson set up in turn, then presses at any moment, some on an empty battery. */
const practices = (): object[] =>
  Array.from({ length: 12 }, () => {
    let now = T;
    let p: Parameters<typeof prepare>[0] = { cells: Array.from({ length: 100 }, () => null), state: null, events: [] };
    return {
      presses: Array.from({ length: 24 }, (_, i) => {
        now += upTo(9000);
        const lesson = i % 6 === 0 ? { id: QUAD_TUTORIAL_STEPS[i / 6]!.id, at: now } : null;
        if (lesson) p = prepare(p, lesson.id, lesson.at);
        now += upTo(3000);
        const cell = { x: upTo(10), y: upTo(10) };
        const color = upTo(8);
        const burst = p.state?.powerups.includes('burst') === true && roll() < 0.6;
        const { next, result } = practicePlace(p, cell, String(color), burst, now, [roll(), roll()]);
        p = next;
        return { lesson, now, cell, color, burst, ...(result.ok ? { cells: result.cells.length, free: result.free, earned: result.earned.length > 0 } : { wait: result.reason === 'cooldown' ? result.retryAfterMs : null }) };
      }),
      board: p.cells.map((c) => (c === null ? -1 : Number(c))),
    };
  });

/** Where an address on our hosts ends up, and whether that is a board: the site's own redirects, followed. */
const boards = (): object[] =>
  ['afterclass.lol/canvas', 'afterclass.lol/canvas/', 'afterclass.lol/canvas?at=1,2,3,4', 'afterclass.lol/', 'afterclass.lol/archives', 'afterclass.lol/canvases', 'quad.afterclass.lol/', 'quad.afterclass.lol/canvas', 'quad.afterclass.lol/archives', 'quad.afterclass.lol/shop'].map((address) => {
    let url = new URL(`https://${address}`);
    for (let i = 0; i < 4; i += 1) {
      const next = routePage(url.host, url.pathname.replace(/(.)\/$/, '$1'), url.search, 'https', { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' });
      if (next.kind === 'next') break;
      url = new URL(next.to);
    }
    // A game's front door is a page of its own that goes straight on to the board (app/page.tsx).
    const front = url.pathname === '/' && url.host !== 'afterclass.lol';
    return { url: `https://${address}`, host: front || url.pathname === '/canvas' ? url.host : null };
  });

const jumps = (): object[] => ['', '?', '?at=', '?at=1,2,3,4', '?x=1&at=30,20,30,30&y=2', '?at=1,2,3', '?at=1,2,3,4,5', '?at=40,0,1,1', '?at=0,30,1,1', '?at=1,1,0,4', '?at=-1,2,3,4', '?at=1.5,2,3,4', '?at=a,b,c,d', '?at=1%2C2%2C3%2C4', '?at=999999,2,3,4', '?at=1,,3,4', '?at= 1,2,3,4'].map((search) => ({ search, block: jumpTarget(search, BOARD.width, BOARD.height) }));

/** The plate's few characters beside LIVE, at moments either side of midnight and of a clock change. */
const lives = (): object[] => {
  const window = (startsAt: string, minutes: number, more: Partial<platform.LiveWindow> = {}): platform.LiveWindow => ({ startsAt, endsAt: new Date(Date.parse(startsAt) + minutes * 60_000).toISOString(), live: false, ...more });
  const live = (here: number | null, w: platform.LiveWindow | null): platform.GameLive => ({ id: 'quad', here, minPlayers: 5, window: w });
  const nine = '2026-12-28T02:00:00.000Z';
  const cases: readonly (readonly [platform.GameLive, string])[] = [
    [live(12, null), '2026-12-27T23:00:00.000Z'],
    [live(null, null), '2026-12-27T23:00:00.000Z'],
    [live(null, window(nine, 60)), '2026-12-27T23:00:00.000Z'],
    [live(null, window(nine, 60)), '2026-12-28T02:30:00.000Z'],
    [live(null, window(nine, 60)), '2026-12-28T03:00:00.000Z'],
    [live(null, window(nine, 60)), '2026-12-26T23:00:00.000Z'],
    [live(null, window(nine, 60)), '2026-12-24T23:00:00.000Z'],
    [live(null, window('2026-12-28T17:30:00.000Z', 90)), '2026-12-28T04:59:00.000Z'],
    [live(null, window('2026-12-28T17:30:00.000Z', 90, { reason: 'Finals week study break', reasonShort: 'study break' })), '2026-12-28T17:45:00.000Z'],
    [live(null, window('2026-12-28T17:30:00.000Z', 90, { reason: 'Finals week study break' })), '2026-12-28T17:45:00.000Z'],
    [live(null, window('2026-11-02T02:00:00.000Z', 60)), '2026-10-31T23:30:00.000Z'],
    [live(null, window('2026-11-02T02:00:00.000Z', 60)), '2026-11-01T04:30:00.000Z'],
  ];
  return cases.flatMap(([one, now]) => ['America/New_York', 'America/Los_Angeles', 'Asia/Kolkata'].map((zoneName) => ({ live: one, now, zone: zoneName, text: liveLine(one, Date.parse(now), zoneName)?.short ?? null })));
};

/** One of every message the server sends, typed by the contract, and what each is to the board. */
const at = { x: 3, y: 4 } as domain.Coordinate;
const WIRE: readonly (readonly [string, ws.ServerToClientMessage])[] = [
  ['subscribed', { type: 'CanvasSubscribed', canvasId: 'c1' as domain.CanvasId }],
  ['cell', { type: 'PixelPlaced', at, color: 5 as domain.ColorIndex, seq: 12 as domain.PerCanvasSequence, by: { handle: 'nightowl' as domain.PublicHandle } }],
  ['cell', { type: 'PixelRolledBack', at, color: 2 as domain.ColorIndex, seq: 13 as domain.PerCanvasSequence }],
  ['cell', { type: 'PixelRolledBack', at, seq: 14 as domain.PerCanvasSequence }],
  ['reread', { type: 'RegionRolledBack', region: { x1: 0, y1: 0, x2: 4, y2: 4 } }],
  ['reread', { type: 'CanvasLifecycleChanged', status: 'frozen', seq: 15 as domain.PerCanvasSequence }],
  ['replaced', { type: 'CanvasLifecycleChanged', status: 'archived', seq: 16 as domain.PerCanvasSequence }],
  ['event', { type: 'GameEventAnnounced', event: event('land_rush', 0, 90_000, { zone }), now: T }],
  ['event', { type: 'GameEventAnnounced', event: event('land_rush', 0, 90_000, { zone: null }), now: T }],
  ['cancelled', { type: 'GameEventCancelled', id: 'e1' }],
  ['shield', { type: 'ShieldRaised', shield: { id: 's1', ...zone, endsAt: T }, now: T }],
  ['rules', { type: 'GameRulesChanged' }],
  ['none', { type: 'Heartbeat' }],
  ['none', { type: 'PresenceUpdated', approximateActive: 4 }],
];

/** The answers the app reads, typed by the contract, so a field renamed on the server fails here first. */
const placed: dto.PlacePixelResultResponse = { at, color: 5 as domain.ColorIndex, seq: 12 as domain.PerCanvasSequence, placedAt: '2026-12-25T20:00:00.000Z', cooldownMs: 300_000, cells: [{ at, seq: 12 as domain.PerCanvasSequence }, { at: { x: 4, y: 4 } as domain.Coordinate, seq: 13 as domain.PerCanvasSequence }], game: { ...extra(true, ['burst'], []), now: T, me: me(2, [[0, 300_000]]) } };
const used: gameplay.PowerupResponse = { used: 'shield', shield: { id: 's1', ...zone, endsAt: T + 600_000 }, now: T, me: me(3, []) };
const meta: dto.CanvasMetaResponse = { id: 'c1' as domain.CanvasId, term: 'Fall 2026', status: 'active', width: 40, height: 30, palette: 'default', accent: '#CC0033' };
const history: dto.PixelHistoryListResponse = { data: [{ color: 5 as domain.ColorIndex, seq: 12 as domain.PerCanvasSequence, owner: { handle: 'nightowl' as domain.PublicHandle }, placedAt: '2026-12-25T20:00:00.000Z' }, { color: 6 as domain.ColorIndex, seq: 14 as domain.PerCanvasSequence, placedAt: '2026-12-25T21:00:00.000Z' }], page: { nextCursor: null } };

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const app = (file: string): string => read(`../../../ios/Afterclass/${file}`);

/** The board's glide as the site's sheet times it, worked out the way a browser does. */
const GLIDE = /\.quad-glide > \* \{[^}]*transition-duration: (\d+)ms;\s*transition-timing-function: cubic-bezier\(([^)]+)\)/.exec(read('../canvas/game.css'));
const glides = (): object[] => {
  const [x1, y1, x2, y2] = GLIDE![2]!.split(',').map(Number) as [number, number, number, number];
  const along = (s: number, a: number, b: number): number => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
  return Array.from({ length: 23 }, (_, i) => {
    const t = (i - 1) / 20;
    if (t <= 0 || t >= 1) return { t, eased: t <= 0 ? 0 : 1 };
    let s = t;
    for (let turn = 0; turn < 60; turn += 1) s -= (along(s, x1, x2) - t) / (3 * (1 - s) ** 2 * x1 + 6 * (1 - s) * s * (x2 - x1) + 3 * s * s * (1 - x2));
    return { t, eased: along(s, y1, y2) };
  });
};

const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;
const hex = (color: string): string => `0x${color.slice(1).toUpperCase()}`;
const words = (list: Readonly<Record<string, string>>): string[] => Object.entries(list).map(([key, text]) => `        ${JSON.stringify(key)}: ${JSON.stringify(text)},`);
const rows = (art: readonly string[]): string => `[${art.map((row) => `"${row}"`).join(', ')}]`;

describe('Quad in the iPhone app', () => {
  it('has the site\'s colors, words, art and notes', async () => {
    const art = [
      '// Written from Quad\'s own colors, words, art and notes by apps/web/src/platform/native-quad.test.ts. Do not',
      '// edit: change them there (packages/config/src/palette.ts, apps/web/src/canvas), then run that test with `-u`.',
      '',
      'enum QuadArt {',
      '    struct Shade {',
      '        let index: Int',
      '        let rgb: UInt32',
      '        let name: String',
      '    }',
      '',
      '    struct Word {',
      '        let rgb: UInt32',
      '        let name: String',
      '    }',
      '',
      '    static let palettes: [String: [Shade]] = [',
      ...PALETTES.flatMap((palette) => [`        "${palette.key}": [`, ...palette.colors.map((c) => `            Shade(index: ${c.index}, rgb: ${hex(c.hex)}, name: "${c.name}"),`), '        ],']),
      '    ]',
      '',
      '    /// Everyday words for a mixed color, beside the palette\'s own names.',
      '    static let words: [Word] = [',
      ...COLOR_WORDS.map(([name, shade]) => `        Word(rgb: ${hex(shade)}, name: "${name}"),`),
      '    ]',
      '',
      '    static let events: [String: String] = [',
      ...words(gameplay.EVENT_NAMES),
      '    ]',
      '',
      '    static let powers: [String: String] = [',
      ...words(gameplay.POWERUP_NAMES),
      '    ]',
      '',
      '    /// Why the server turned a play down, by its reason.',
      '    static let refusals: [String: String] = [',
      ...words(REFUSALS),
      '    ]',
      '',
      '    /// What each power-up looks like in the hand.',
      '    static let slots: [String: [String]] = [',
      ...Object.entries(SLOT_ART).map(([kind, shape]) => `        "${kind}": ${rows(shape)},`),
      '    ]',
      '',
      '    /// The eyedropper; "c" is the color in it.',
      `    static let dropper: [String] = ${rows(DROPPER)}`,
      '',
      '    /// The practice round: what each lesson asks for, and what it says once it is done.',
      `    static let practiceVersion = ${QUAD_TUTORIAL_VERSION}`,
      '    static let practice: [Quad.Practice.Lesson] = [',
      ...QUAD_TUTORIAL_STEPS.map((step) => `        .init(id: "${step.id}", title: ${JSON.stringify(step.title)}, body: ${JSON.stringify(step.body)}, done: ${JSON.stringify(step.done)}),`),
      '    ]',
      '',
      '    /// Each sound: how high in Hz, when it starts and how long it lasts, in seconds.',
      '    static let notes: [String: [[Double]]] = [',
      ...Object.entries(NOTES).map(([name, notes]) => `        "${name}": ${JSON.stringify(notes).replaceAll(',', ', ')},`),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(art).toMatchFileSnapshot('../../../ios/Afterclass/Rules/QuadArt.swift');
  });

  it('is held to the site\'s own answers', async () => {
    const all = {
      countdown: [-5, 0, 1, 999, 1000, 1001, 59_000, 59_001, 60_000, 61_000, 300_000, 3_661_000].map((ms) => ({ ms, text: formatCountdown(ms) })),
      names: names(),
      mixes: mixes(),
      landings: landings(),
      glides: glides(),
      fits: fits(),
      spots: spots(),
      games: games(),
      steps: steps(),
      said: said(),
      boards: boards(),
      jumps: jumps(),
      practices: practices(),
      lives: lives(),
      cheers: cheers(),
      statuses: [400, 401, 403, 404, 422, 429, 500].map((status) => ({ status, text: placementStatusMessage(status), cooling: placementStatusMessage(status, 'COOLDOWN_ACTIVE'), report: reportStatusMessage(status) })),
      wire: WIRE.map(([kind, message]) => ({ kind, text: JSON.stringify(message) })),
      placed,
      used,
      meta,
      history,
    };
    // Every step of the ladder and every kind of event is asked about, or the list proves little.
    expect(new Set(steps().map((s) => (s as { step: string }).step)).size).toBe(9);
    expect(new Set(GAMES.flatMap((g) => g.events.map((e) => e.kind))).size).toBe(Object.keys(gameplay.EVENT_NAMES).length);
    await expect(lines(all)).toMatchFileSnapshot('../../../ios/Checks/quad.json');
  });

  it('the board opens in Swift from an address the site has', () => {
    expect(app('Screens.swift')).toContain('case "/canvas": if let host = page.host { QuadScreen(host: host, query: page.query) }');
    expect(existsSync(fileURLToPath(new URL('../app/canvas/page.tsx', import.meta.url)))).toBe(true);
    // Before the root's own paths are looked at: a board stands on a game's host.
    const router = app('Router.swift');
    expect(router.indexOf('site.board(url)')).toBeGreaterThan(0);
    expect(router.indexOf('site.board(url)')).toBeLessThan(router.indexOf('guard url.host?.lowercased() == site.root'));
    // It has the whole glass: said in the shell, since iOS leaves the tab bar standing when a screen on the trail asks for it.
    expect(app('Rules/MainTab.swift')).toMatch(/static let whole: Set<String> = \[[^\]]*"\/canvas"/);
    expect(app('QuadScreen.swift')).not.toContain('for: .tabBar');
    // And the pictures of the app show it (scripts/ios/pictures.mjs).
    expect(read('../../../../scripts/ios/pictures.mjs')).toContain("drawn.push('/canvas')");
    const inside = [...(/'\/canvas': \[([^\]]*)\]/.exec(read('../../../../scripts/ios/pictures.mjs'))?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]!);
    expect(inside).toContain('cheer');
    expect(inside.filter((part) => !app('QuadScreen.swift').includes(`"${part}"`))).toEqual([]);
  });

  it('the pixel lettering is in the app, under the name it is asked for by', () => {
    const name = /static func pixel\([^)]*\)[^{]*\{[^}]*\.custom\("([^"]+)"/.exec(app('Look.swift') + app('QuadTray.swift') + app('QuadTag.swift') + app('QuadLessons.swift') + app('QuadScreen.swift'))?.[1];
    const face = readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/Fonts/PressStart2P-Latin.ttf', import.meta.url)));
    expect(name).toBeTruthy();
    expect(face.includes(Buffer.from(name!, 'latin1')) || face.includes(Buffer.from(name!, 'utf16le').swap16())).toBe(true);
    expect(read('../../../ios/Info.plist')).toContain('<string>PressStart2P-Latin.ttf</string>');
  });

  it('the board glides for as long as the site\'s does', () => {
    expect(app('QuadBoard.swift')).toContain(`static let glide = ${Number(GLIDE![1]) / 1000}`);
    expect(app('QuadBoard.swift')).toContain(`Animation.timingCurve(${GLIDE![2]}, duration: QuadStage.glide)`);
    // Without this line in it iOS holds an app's own drawing to 60 frames a second, on a phone that has 120.
    expect(read('../../../ios/Info.plist')).toMatch(/<key>CADisableMinimumFrameDurationOnPhone<\/key>\s*<true\/>/);
  });

  it('the one key says the same words', () => {
    const key = /const placeLabel = \{([\s\S]*?)\}\[state\];/.exec(read('../canvas/canvas-view.tsx'))![1]!;
    const said = [...key.matchAll(/'([^']+)'|`([^`$]*)[^`]*`/g)].map((m) => (m[1] ?? m[2])!).filter((text) => /^[A-Z]/.test(text));
    expect(said.length).toBeGreaterThan(12);
    const says = /static func says\([\s\S]*?\n    \}\n/.exec(app('Rules/QuadRules.swift'))![0];
    expect(said.filter((text) => !says.includes(`"${text}`))).toEqual([]);
  });

  it('a board on its way is a blank board, with no word of loading anywhere', () => {
    const [view, css, screen] = [read('../canvas/canvas-view.tsx'), read('../canvas/game.css'), app('QuadScreen.swift')];
    expect(view).toContain('<span role="img" aria-label="Loading the board" className="quad-ghost" />');
    expect(screen).toContain('.accessibilityLabel("Loading the board")');
    expect(view).toContain('<span role="img" aria-label="Loading">···</span>');
    expect(screen).toContain('"OFFLINE" : "···")');
    const ghost = /\.quad-ghost \{[\s\S]*?\n\}/.exec(css)![0];
    expect(screen).toContain(`private static let cells = ${100 / Number(/100% ([\d.]+)%/.exec(ghost)![1])}`);
    expect(screen).toContain(`Look.paper.opacity(${Number(/var\(--text\) (\d+)%/.exec(ghost)![1]) / 100})`);
    // Three steps down and three back up, in the time the site takes, to the same shade.
    const [, time, steps] = /quad-ghost ([\d.]+)s steps\((\d), jump-none\) infinite alternate/.exec(ghost)!;
    const least = Number(/@keyframes quad-ghost \{\s*to \{\s*opacity: ([\d.]+)/.exec(css)![1]);
    const down = Array.from({ length: Number(steps) }, (_, i) => Number((1 - ((1 - least) * i) / (Number(steps) - 1)).toFixed(3)));
    expect(screen).toContain(`breath = [${[...down, ...[...down].reverse()].join(', ')}]`);
    expect(screen).toContain(`by: ${Number((Number(time) / Number(steps)).toFixed(3))})`);
  });

  it('an achievement unlocked on the board is cheered there, for as long as on the site, and put down as read', () => {
    expect(app('Rules/Cheers.swift')).toContain(`static let lasts = ${CHEER_MS / 1000}`);
    const [site, flash] = [read('./cheer.tsx') + read('../canvas/canvas-view.tsx'), app('Cheer.swift')];
    for (const path of ['/api/v1/notifications?limit=10', '/api/v1/notifications/read']) {
      expect(site).toContain(`'${path}'`);
      expect(flash).toContain(`"${path}"`);
    }
    // It never takes a tap, and it stands still for a player who asked for less motion.
    expect(flash).toContain('.allowsHitTesting(false)');
    expect(flash).toContain('if calm {');
    // It fades as one picture, as the site's does: left to fade piece by piece, the medal's shadow shows through it.
    for (const [file, fades] of [[flash, 'pose.words'], [flash, 'pose.shows'], [app('QuadScreen.swift'), 'calm ? 1 : Self.breath[step]']] as const) expect(file.split(`.opacity(${fades})`)[0]!.trimEnd().endsWith('.compositingGroup()'), fades).toBe(true);
    // One player's flash never outlives them: the next one's starts afresh.
    expect(app('QuadScreen.swift')).toMatch(/CheersFor\(handle: card\.handle[^\n]*\.id\(card\.handle\)/);
  });

  it('a pixel that landed frees the key at once: counting the tickets it paid is nobody\'s wait', () => {
    expect(app('QuadScreen.swift')).toContain('Task { await session.refresh() } // a pixel pays tickets');
  });

  it('the live line goes only to our own hosts, as the player, and never on to another', () => {
    const api = app('API.swift');
    const socket = /func socket\([\s\S]*?\n    \}\n/.exec(api)![0];
    expect(socket).toContain('site.owns(url)');
    expect(socket).toContain('URL(string: "wss://\\(host)\\(path)")');
    expect(socket).toContain('forHTTPHeaderField: "Origin"');
    // The session is a cookie for https alone, so it is asked for by that form of the address.
    expect(socket).toContain('Jar.header(await cookies.allCookies(), for: url)');
    expect(api.match(/= URLSession\(configuration: config, delegate: Straight\(\), delegateQueue: nil\)/g)).toHaveLength(2);
    expect(api).toContain('completionHandler(nil)');
  });

  it('nothing a picture is taken with is in a release', () => {
    const screen = app('QuadScreen.swift');
    expect(screen.replace(/#if DEBUG[\s\S]*?#endif/g, '')).not.toMatch(/rehears/i);
  });
});
