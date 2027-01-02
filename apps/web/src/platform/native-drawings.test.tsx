// The iPhone app draws the arcade's covers and the feed's scenes itself (docs/IOS.md §1h). They are drawn
// once, on the site: this turns each into plain shapes (drawing.ts) and keeps them in the app's
// Drawings.json, with a small grid of what each should look like for the app's own check in CI
// (apps/ios/Checks/main.swift). After changing one, run
// `npx vitest run src/platform/native-drawings.test.tsx -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { daily, platform, room } from '@quad/core';
import { nameOf } from '@quad/config';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { COVERS, ENCORE, LATER } from './covers';
import { WhatsOnArt } from './club-art';
import { DailyBandScene, DailyScene } from './daily-art';
import DeadlineCover from './deadline-cover';
import { BEAT, MOVES, TAG, color, drawing, type Drawn, type Key, type Letters, type Options } from './drawing';
import * as art from './feed-art';
import { CabinetScene } from './first-art';
import { MidnightScene, PromptsScene, RareScene } from './game-scenes';
import letters from './letters.json';
import { ShopScene } from './shop-art';

vi.mock('./character', async (real) => ({
  ...(await real<typeof import('./character')>()),
  tileOf: () => '$tile',
  // Who it is, where and how big: the app draws the person.
  Person: ({ look, x, y, r, over, pose }: { look: string; x: number; y: number; r: number; over?: object; pose?: string }) => {
    const worn = { ...over, ...(pose === 'play' ? { play: 1 } : {}) };
    return <g data-who={look} data-x={x} data-y={y} data-r={r} {...(Object.keys(worn).length > 0 ? { 'data-over': JSON.stringify(worn) } : {})} />;
  },
}));
vi.mock('./player', async (real) => ({ ...(await real<typeof import('./player')>()), usePlayer: () => ({ player: { card: who('me') } }) }));

const who = (name: string): { handle: string; look: string } => ({ handle: name, look: name });
const people = (n: number): Array<{ handle: string; look: string }> => Array.from({ length: n }, (_, i) => who(`p${i}`));
/** More than any scene draws, so the tag that counts the rest is there. */
const MANY = 99;
const slot = (name: string): number => name as unknown as number;

interface Source extends Options {
  readonly art: ReactElement;
  readonly color?: string;
  readonly ink?: string;
}

const outlined = { letters: letters as unknown as Letters };
const covers = [...Object.entries(COVERS), ['encore', ENCORE] as const, ...LATER.map((g) => [g.id, g] as const)];
const MOODS = ['plain', 'glad', 'out'] as const;
const MARKS = room.STAMPS;

const SOURCES: Readonly<Record<string, Source>> = {
  ...Object.fromEntries(covers.map(([id, c]) => [`cover.${id}`, { art: <c.Art />, color: c.color, ink: c.ink ?? '#ffffff', ...outlined }])),
  ...Object.fromEntries(covers.flatMap(([id, c]) => (c.Stage ? [[`stage.${id}`, { art: <c.Stage />, ...outlined }]] : []))),
  ...Object.fromEntries(covers.flatMap(([id, c]) => (c.Wordmark ? [[`wordmark.${id}`, { art: <c.Wordmark /> }]] : []))),
  // A game for adults is in no public list of covers, and has the iPhone app's own name on it here (ADR-0062).
  'cover.deadline': { art: <DeadlineCover name={nameOf('deadline', true) as string} />, color: '#b8c4ff', ink: '#0b0d1c', ...outlined },
  'daily.band': { art: <DailyBandScene /> },
  'daily.scene': { art: <DailyScene /> },
  'whats-on': { art: <WhatsOnArt /> },

  ...Object.fromEntries([1, 2, 3].flatMap((n) => [
    [`finished.${n}`, { art: <art.FinishedScene people={people(n)} count={MANY} />, tags: ['+more'] }],
    [`won.${n}`, { art: <art.WonScene people={people(n)} count={MANY} />, tags: ['+more'] }],
  ])),
  knockout: { art: <art.KnockoutScene winner={who('p0')} loser={who('p1')} /> },
  ...Object.fromEntries([0, 1, 2].map((n) => [`drop.${n}`, { art: <art.DropScene people={people(n)} count={MANY}>{null}</art.DropScene>, tags: ['+more'] }])),
  'today.open': { art: <art.TodayScene done={false} points={null} /> },
  // Its five tiles wear what each answer was worth.
  'today.done': { art: <art.TodayScene done points={[0, 0, 0, 0, 0]} />, paint: (a) => (a['width'] === '28' && a['x'] ? `$tile${Math.round((Number(a['x']) + 80) / (28 * 1.18))}` : undefined) },
  cabinet: { art: <CabinetScene /> },
  quiet: { art: <art.QuietScene /> },
  'quiet.tomorrow': { art: <art.QuietScene tomorrow /> },
  'board.ahead': { art: <art.BoardScene other={who('p0')} ahead /> },
  'board.behind': { art: <art.BoardScene other={who('p0')} ahead={false} /> },
  'door.lit': { art: <art.DoorScene owner={who('p0')} lit /> },
  'door.dark': { art: <art.DoorScene owner={who('p0')} lit={false} /> },
  pixel: { art: <art.PixelScene /> },
  'match.open': { art: <art.MatchScene opponent={null} /> },
  ...Object.fromEntries(MOODS.map((mood) => [`match.${mood}`, { art: <art.MatchScene opponent={who('p0')} mood={mood} /> }])),
  join: { art: <art.JoinScene /> },
  territory: { art: <art.TerritoryScene cells={1} where="" />, tags: ['lost'], cell: (a) => a['width'] === '34' && a['rx'] === '6', unlit: '#ffd635' },
  added: { art: <art.AddedScene /> },
  'shared.1': { art: <art.SharedScene people={people(1)} /> },
  'shared.2': { art: <art.SharedScene people={people(2)} /> },
  ...Object.fromEntries([1, 2, 3, 4].map((n) => {
    let next = 0;
    return [`stamped.${n}`, { art: <art.StampedScene stamps={MARKS.slice(0, n)} />, place: (_: unknown, first: Readonly<Record<string, string>>) => (first['r'] === '34' ? `stamp${next++}` : undefined) }];
  })),
  roomweek: { art: <art.RoomWeekScene /> },
  result: { art: <art.ResultScene film={null} /> },
  hunt: { art: <art.HuntScene finds={slot('$finds')} /> },
  bracket: { art: <art.BracketScene /> },
  // The number is set smaller the longer it is.
  'wrapped.short': { art: <art.WrappedScene n="$n" /> },
  'wrapped.mid': { art: <art.WrappedScene n="$num" /> },
  'wrapped.long': { art: <art.WrappedScene n="$number" /> },
  event: { art: <art.EventScene month="$month" day="$day" /> },
  note: { art: <art.NoteScene /> },
  // What today's game shows of itself the first time it is opened.
  'how.daily.prompts': { art: <PromptsScene prompts={daily.PROMPTS_PER_DAY} seconds={slot('$seconds')} />, enters: true },
  'how.daily.rare': { art: <RareScene least={daily.MIN_POINTS} most={daily.MAX_POINTS} />, enters: true },
  'how.daily.once': { art: <MidnightScene tickets={30} />, enters: true, say: { '+30': '$tickets' } },
  ...Object.fromEntries(MOODS.map((mood) => [`moment.${mood}`, { art: <art.MomentScene owner={who('p0')} plate="1" mood={mood} />, tags: ['plate'] }])),
  turf: { art: <art.TurfScene owner={who('p0')} part="" held={1} />, tags: ['held'], cell: (a) => a['width'] === '20' && a['rx'] === '4', unlit: '#1e2456' },
  ...Object.fromEntries(platform.SHOP_ART_KINDS.map((kind) => [`shop.${kind}`, { art: <ShopScene look={{ kind, color: '$shop', logo: null }} name="" /> }])),
  ...Object.fromEntries(MARKS.map((stamp) => [`stamp.${stamp}`, { art: <art.StampMark stamp={stamp} /> }])),
  ...Object.fromEntries((['rock', 'paper', 'scissors'] as const).map((move) => [`throw.${move}`, { art: <svg viewBox="0 0 9 9" shapeRendering="crispEdges">{art.throwMark(move, 0, 0, 9, '$ink')}</svg> }])),
};

const markup = (name: string): string => renderToStaticMarkup((SOURCES[name] as Source).art);
const made = Object.fromEntries(Object.entries(SOURCES).map(([name, source]) => [name, { ...(source.color ? { color: color(source.color), ...(source.ink ? { ink: color(source.ink) } : {}) } : {}), ...drawing(markup(name), source) }]));

/** What the card fills in, for a picture of a drawing on its own. */
const PAINT: Readonly<Record<string, string>> = { room: '#ff7a1a', far: '#b75a1b', $tile: '#19c2a0', $shop: '#3f7fd6', $ink: '#0b0d1c', $tile0: '#7cf29a', $tile1: '#3ddc84', $tile2: '#1f9d57', $tile3: '#2a3070', $tile4: '#7cf29a' };
const paint = (c: string): string => PAINT[c] ?? c;
const BACK = '#ff7a1a';

/** A drawing back as SVG, at rest and without its words. `tagged` hangs its tags, at their narrowest. */
function svg({ w, h, parts }: Drawn, tagged = false): string {
  const marks = parts.flatMap(({ acts = [], marks: all }) => {
    const alpha = acts.reduce((n, act) => n * (act.enters ? 1 : (act.keys[0]?.alpha ?? 1)), 1);
    return all.flatMap((m, i) => {
      if ('tag' in m && tagged) {
        const sheet = (x: number, y: number, look: string): string => `<rect x="${x - m.min / 2}" y="${y - 26}" width="${m.min}" height="52" rx="12" ${look}/>`;
        return [`<g transform="matrix(${m.at.join(' ')})">${sheet(5, 5, `fill="${art.INK}"`)}${sheet(0, 0, `fill="${m.fill}" stroke="${art.INK}" stroke-width="4"`)}</g>`];
      }
      if (!('d' in m)) return [];
      const clip = m.clip ? `<clipPath id="c${i}"><path d="${m.clip}"/></clipPath>` : '';
      return [`${clip}<path d="${m.d}" fill="${m.fill ? paint(m.fill) : 'none'}"${m.line ? ` stroke="${paint(m.line)}" stroke-width="${m.width}"${m.cap ? ' stroke-linecap="round"' : ''}${m.join ? ' stroke-linejoin="round"' : ''}${m.dash ? ` stroke-dasharray="${m.dash.join(' ')}"` : ''}` : ''}${m.odd ? ' fill-rule="evenodd"' : ''}${m.crisp ? ' shape-rendering="crispEdges"' : ''} opacity="${(m.alpha ?? 1) * alpha}"${m.clip ? ` clip-path="url(#c${i})"` : ''}/>`];
    });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${BACK}"/>${marks.join('')}</svg>`;
}

/** The site's own markup, made into a picture the same way: its colors filled in, its words and named players left out. */
function site(name: string, { w, h }: Drawn): string {
  const own = /<svg.*<\/svg>/s.exec(markup(name))?.[0] ?? '';
  const [open = ''] = /^<svg[^>]*>/.exec(own) ?? [];
  const [x = 0, y = 0] = (/viewBox="([^"]*)"/.exec(open)?.[1] ?? '').split(' ').map(Number);
  const hidden = Object.entries(MOVES).filter(([, move]) => move.keys[0]?.alpha === 0 && !move.enters).map(([c]) => c);
  const body = own.slice(open.length)
    .replace(/<text.*?<\/text>/gs, '')
    .replace(/var\(--room\)/g, PAINT['room'] as string).replace(/var\(--fd-far[^)]*\)+/g, PAINT['far'] as string)
    .replace(/"(\$\w+)"/g, (_, c: string) => `"${paint(c)}"`)
    .replace(new RegExp(`class="(${hidden.join('|')})"`, 'g'), 'opacity="0"');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"${open.includes('crispEdges') ? ' shape-rendering="crispEdges"' : ''}><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${BACK}"/>${body}`;
}

const pixels = async (text: string, width: number): Promise<Buffer> => sharp(Buffer.from(text), { density: 144 }).resize({ width }).removeAlpha().raw().toBuffer();

const GRID = 12;
/** The average color of each of 12 by 12 fields of a drawing stretched to a square, as hex. */
async function grid(d: Drawn): Promise<string> {
  const side = GRID * 20;
  const raw = await sharp(Buffer.from(svg(d).replace(/ width="[\d.]+" height="[\d.]+"/, ` width="${side}" height="${side}" preserveAspectRatio="none"`).replaceAll(' shape-rendering="crispEdges"', ''))).removeAlpha().raw().toBuffer();
  const sums = new Float64Array(GRID * GRID * 3);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const at = (Math.floor(y / 20) * GRID + Math.floor(x / 20)) * 3;
      for (let c = 0; c < 3; c++) sums[at + c] = (sums[at + c] as number) + (raw[(y * side + x) * 3 + c] as number);
    }
  }
  return Buffer.from(Array.from(sums, (n) => Math.round(n / 400))).toString('hex');
}

describe('the site\'s drawings in the iPhone app', () => {
  it('are all there', async () => {
    const text = `{\n${Object.entries(made).map(([name, d]) => `${JSON.stringify(name)}:${JSON.stringify(d)}`).join(',\n')}\n}\n`;
    await expect(text).toMatchFileSnapshot('../../../ios/Afterclass/Drawings.json');
  });

  // The app reads six figures and nothing else: a cover's `#fff` came out blue on the key under it.
  it('say their colors in full', () => {
    const own = Object.entries(made).flatMap(([name, d]) => ['color', 'ink'].map((k) => [name, k, (d as Record<string, unknown>)[k]] as const)).filter(([, , value]) => value !== undefined);
    expect(own.length).toBeGreaterThan(20);
    expect(own.filter(([, , value]) => !/^#[0-9a-f]{6}$/.test(String(value)))).toEqual([]);
  });

  // The words are left out of both: a page sets them in type, the app has them as shapes or sets them itself.
  it.each(Object.keys(SOURCES))('%s is the same picture', async (name) => {
    const source = SOURCES[name] as Source;
    const plain = drawing(markup(name), { ...source, ...(source.letters ? { letters: new Proxy({}, { get: () => [1, ''] }) } : {}), paint: undefined, place: undefined, ...(source.cell ? { cell: undefined, unlit: undefined } : {}) } as Options);
    const [ours, theirs] = await Promise.all([pixels(svg(plain, true), 300), pixels(site(name, plain), 300)]);
    expect(ours.length).toBe(theirs.length);
    let off = 0;
    for (let i = 0; i < ours.length; i++) if (Math.abs((ours[i] as number) - (theirs[i] as number)) > 24) off += 1;
    expect(off / ours.length).toBeLessThan(0.0005);
  }, 20_000);

  it('are held to a small grid of colors in the app\'s own check', async () => {
    const lines: string[] = [];
    for (const [name, d] of Object.entries(made)) lines.push(`${JSON.stringify(name)}:${JSON.stringify(await grid(d))}`);
    await expect(`{\n${lines.join(',\n')}\n}\n`).toMatchFileSnapshot('../../../ios/Checks/drawings.json');
  }, 60_000);

  it('a tag is as wide as the page makes it', () => {
    for (const held of [1, 12, 123, 1234, 12345]) {
      const text = held.toLocaleString('en-US');
      const width = /<rect[^>]*width="([\d.]+)" height="52"/.exec(renderToStaticMarkup(<art.TurfScene owner={who('p0')} part="" held={held} />))?.[1];
      expect(Number(width)).toBe(Math.max(TAG.min, TAG.base + TAG.per * text.length));
    }
  });
});

describe('what moves', () => {
  const css = ['feed.css', 'platform.css', 'howto.css', 'adult-covers.css'].map((file) => readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), 'utf8')).join('\n');

  const ease = (said: string): Key['ease'] => (said.includes('steps(') ? 'step' : said.includes('ease-in-out') ? 'io' : said.includes('ease-out') ? 'o' : said.includes('ease-in') ? 'i' : undefined);
  const key = (body: string): Omit<Key, 't'> => {
    const go = /translate(?:\((-?[\d.]+)(?:px)?, ?(-?[\d.]+)(?:px)?\)|X\((-?[\d.]+)px\)|Y\((-?[\d.]+)(?:px)?\)|: (-?[\d.]+)(?:px)? (-?[\d.]+)(?:px)?;)/.exec(body);
    const [x, y] = go ? [Number(go[1] ?? go[3] ?? go[5] ?? 0), Number(go[2] ?? go[4] ?? go[6] ?? 0)] : [0, 0];
    const next = ease(/animation-timing-function: ([^;]+)/.exec(body)?.[1] ?? '');
    const turn = /rotate\((-?[\d.]+)deg\)/.exec(body)?.[1];
    const [, grow, tall] = /scale(?:\(|: )([\d.]+)(?:, ?([\d.]+))?/.exec(body) ?? [];
    const alpha = /opacity: ([\d.]+)/.exec(body)?.[1];
    const offset = /stroke-dashoffset: (-?[\d.]+)/.exec(body)?.[1];
    return {
      ...(x || y ? { go: [x, y] as const } : {}),
      ...(turn ? { turn: Number(turn) } : {}),
      ...(grow && Number(grow) !== 1 ? { grow: Number(grow) } : {}),
      ...(tall ? { tall: Number(tall) } : {}),
      ...(alpha && Number(alpha) !== 1 ? { alpha: Number(alpha) } : {}),
      ...(offset === '1' ? { drawn: 0 } : offset && offset !== '0' ? { run: Number(offset) } : {}),
      ...(next ? { ease: next } : {}),
    };
  };

  it.each(Object.keys(MOVES))('%s moves as its sheet says', (name) => {
    const move = MOVES[name] as (typeof MOVES)[string];
    // Its rule: alone for the feed, under `data-play` on the arcade, under `data-on` on a how-to.
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, on = '']) => on.split(',').some((s) => new RegExp(`(^|\\[data-(?:play|on)\\] )\\.${name}$`).test(s.trim().replace(/^.*\*\/\s*/s, '')) && !s.includes(':hover')));
    const body = rules.map((r) => r[2]).join('\n');
    const said = /animation: ([\w-]+) ([\d.]+)(m?s)(.*);/.exec(body);
    if (said) {
      const [, frames = '', time, unit, rest = ''] = said;
      expect(Number(time) * (unit === 's' ? 1000 : 1)).toBe(move.ms);
      expect(rest.includes('infinite')).toBe(move.ever === 1);
      expect(rest.includes('alternate')).toBe(move.back === 1);
      expect(/ (\d+) both/.exec(rest)?.[1] ?? '1').toBe(String(move.times ?? 1));
      expect(ease(rest)).toBe(move.ease);
      expect(/cubic-bezier\(([^)]*)\)/.exec(rest)?.[1]?.split(', ').map(Number)).toEqual(move.bend);
      const block = new RegExp(`@keyframes ${frames} \\{((?:[^{}]*\\{[^{}]*\\})*)`).exec(css)?.[1] ?? '';
      const keys = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, at = '', what = '']) => at.split(',').map((t) => ({ t: { from: 0, to: 1 }[t.trim()] ?? parseFloat(t) / 100, ...key(what) })));
      for (const t of [0, 1]) if (!keys.some((k) => k.t === t)) keys.push({ t });
      expect(keys.sort((a, b) => a.t - b.t)).toEqual(move.keys);
    } else {
      expect(move.held).toBe(1);
      const off = new RegExp(`\\.${name}(?:,[^{}]*)?\\s*\\{\\s*opacity: 0;`).test(css.replace(/\[data-play\][^{}]*\{[^{}]*\}/g, '').replace(/:hover[^{}]*\{[^{}]*\}/g, ''));
      const on = rules.filter(([, sel = '']) => sel.includes('[data-play]')).map((r) => r[2]).join('');
      expect(on).not.toBe('');
      expect([{ t: 0, ...(off ? { alpha: 0 } : {}) }, { t: 1, ...key(on) }]).toEqual(move.keys);
    }
  });

  it('a scene\'s parts come on at the beats its sheet gives them', () => {
    expect(/animation-delay: calc\(var\(--ht-beat, 0\) \* (\d+)ms \+ (\d+)ms\)/.exec(css)?.slice(1).map(Number)).toEqual([BEAT.ms, BEAT.first]);
    // The five tiles of today's game, one after another, each growing out of its own foot and all of them inside the tray.
    const tiles = (made['how.daily.prompts'] as Drawn).parts.filter((p) => p.acts?.length === 2 && p.acts.every((act) => act.enters && act.ms === 380));
    expect(tiles.map((p) => p.acts?.[1]?.wait)).toEqual([6, 8, 10, 12, 14].map((beat) => beat * BEAT.ms + BEAT.first));
    expect(new Set(tiles.map((p) => String(p.acts?.[0]?.around))).size).toBe(1);
    expect(new Set(tiles.map((p) => String(p.acts?.[1]?.around))).size).toBe(5);
  });

  // The keys lie over a scene's right edge (PR 276's check of main found them on the climber's face).
  it('the two players of a rank card stand clear of the keys and of each other', () => {
    const css = readFileSync(fileURLToPath(new URL('./feed.css', import.meta.url)), 'utf8');
    const key = Number(/\.fd-tool \{[^}]*?width: (\d+)px/.exec(css)?.[1]);
    const edge = Number(/\.fd-rail \{[^}]*margin: 16px (\d+)px/.exec(css)?.[1]);
    // On the narrowest phone, 320 across, the keys take the most of the board.
    const room = art.W - ((key + edge) * art.W) / 320;
    expect(room).toBeGreaterThan(300);
    for (const name of ['board.ahead', 'board.behind']) {
      // A person is 40 cells wide, 12 of them to each `r`.
      const [left = [], right = []] = [...markup(name).matchAll(/data-x="([\d.]+)" data-y="[\d.]+" data-r="([\d.]+)"/g)].map(([, x, r]) => [Number(x) - (Number(r) * 20) / 12, Number(x) + (Number(r) * 20) / 12]).sort((a, b) => (a[0] as number) - (b[0] as number));
      expect(left[0], name).toBeGreaterThanOrEqual(0);
      expect(left[1], name).toBeLessThanOrEqual(right[0] as number);
      expect(right[1], name).toBeLessThanOrEqual(room);
    }
  });

  it('nothing is put in its place by the very attribute its move replaces', () => {
    // A move in CSS takes the place of an element's own `transform`: both on one element slide it off its spot.
    for (const name of Object.keys(SOURCES)) {
      const both = [...markup(name).matchAll(/<\w+[^>]*>/g)].map((m) => m[0]).filter((tag) => / transform="/.test(tag) && Object.keys(MOVES).some((c) => new RegExp(`class="[^"]*\\b${c}\\b`).test(tag)));
      expect(both, name).toEqual([]);
    }
  });
});
