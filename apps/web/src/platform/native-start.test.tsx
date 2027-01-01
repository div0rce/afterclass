// The iPhone app has first run of its own (docs/IOS.md §1l). The lounge it happens in, who sits in it and what
// they do is written here from the site's (lounge.tsx, lounge-art.tsx), as pictures made of cells, and so is a
// list of answers its rules are held to: CI works each one out in Swift and compares
// (apps/ios/Checks/StartChecks.swift). After changing the lounge, a step or its words, run
// `npx vitest run src/platform/native-start.test.tsx -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { character, platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { cleanCode, codeMessage, isLikelyEmail, requestMessage } from '@/auth/auth-client';
import { NobodySitting } from './character';
import { SCREENS } from './first';
import { LABEL, PARTY, SCRIPT, placedBy, piecesBy, showAt, showsFor, yoursAt, type Act } from './lounge';
import { FRIENDS } from './regulars';
import { Arrow, BOARD, Board, Confetti, DailyScreen, DormScreen, FACE_Y, ORDER, PICTURES, PIECE_KEYS, PieceArt, SEATS, SignScreen, Snow, Stage, pieceAt, pieceName, pixelsOf } from './lounge-art';
import { STEPS, stepAt, stepsFor, unfinished, type Step } from './setup';
import { LINES } from './start';

const swift = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../ios/Afterclass/${file}`, import.meta.url)), 'utf8');
const site = (file: string): string => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
/** One line to a thing in a list, so a change reads as a change. */
const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

/* ---- From markup to cells ---------------------------------------------------------------------------------- */

/** What is looked at: the corner, and how many cells across and down. */
type Frame = readonly [left: number, top: number, w: number, h: number];
type Cells = (string | null)[];
const SCREEN: Frame = [0, 0, 96, 54];

const attr = (tag: string, name: string): string | null => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const rgb = (hex: string): number[] => (hex.length === 4 ? [...hex.slice(1)].map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
const over = (top: string, under: string, opacity: number): string => `#${rgb(top).map((c, i) => Math.round(rgb(under)[i]! + (c - rgb(under)[i]!) * opacity).toString(16).padStart(2, '0')).join('')}`;

/** The corners of a path made of level and upright lines, which is every path in the lounge. */
function outline(d: string): readonly (readonly [number, number])[][] {
  const shapes: [number, number][][] = [];
  let [x, y] = [0, 0];
  for (const [, op, args] of d.matchAll(/([Mhvz])([^Mhvz]*)/g)) {
    const [a = 0, b = 0] = (args ?? '').trim().split(/[\s,]+/).map(Number);
    if (op === 'M') [x, y] = [a, b];
    else if (op === 'h') x += a;
    else if (op === 'v') y += a;
    if (op === 'M') shapes.push([[x, y]]);
    else if (op !== 'z') shapes.at(-1)!.push([x, y]);
  }
  return shapes;
}

/**
 * Paints a drawing the way a browser does, one cell at a time: what the middle of a cell falls in is its color.
 * Words are left out, since the app sets them in its own copy of the font. `skip` leaves out a class.
 */
function painted(drawing: ReactElement, [left, top, w, h]: Frame, skip?: string): Cells {
  const cells: Cells = Array.from({ length: w * h }, () => null);
  const stack: { readonly x: number; readonly y: number; readonly k: number; readonly out: boolean }[] = [{ x: 0, y: 0, k: 1, out: false }];
  for (const [tag, close, name] of renderToStaticMarkup(<svg>{drawing}</svg>).matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
    if (close) {
      if (name === 'g' || name === 'svg') stack.pop();
      continue;
    }
    const at = stack.at(-1)!;
    const out = at.out || (skip !== undefined && (attr(tag, 'class') ?? '').split(' ').includes(skip));
    if (name === 'g' || name === 'svg') {
      const move = /^translate\((\S+) (\S+)\)(?: scale\((\S+)\))?$/.exec(attr(tag, 'transform') ?? 'translate(0 0)')!;
      const [dx, dy] = name === 'svg' ? [Number(attr(tag, 'x') ?? 0), Number(attr(tag, 'y') ?? 0)] : [Number(move[1]), Number(move[2])];
      stack.push({ x: at.x + dx * at.k, y: at.y + dy * at.k, k: at.k * Number(move[3] ?? 1), out });
      continue;
    }
    if (name !== 'path' || out) continue;
    const fill = attr(tag, 'fill')!;
    const opacity = Number(attr(tag, 'opacity') ?? 1);
    const sides = outline(attr(tag, 'd')!).flatMap((shape) =>
      shape.flatMap(([x, y0], i) => {
        const [x1, y1] = shape[(i + 1) % shape.length]!;
        return x === x1 && y0 !== y1 ? [{ x: at.x + x * at.k, from: at.y + y0 * at.k, to: at.y + y1 * at.k }] : [];
      }),
    );
    for (let row = 0; row < h; row++) {
      const y = top + row + 0.5;
      const crossed = sides.filter(({ from, to }) => (from < y && to > y) || (to < y && from > y)).sort((a, b) => a.x - b.x);
      if (!crossed.length) continue;
      let [winding, i] = [0, 0];
      for (let col = 0; col < w; col++) {
        for (; i < crossed.length && crossed[i]!.x < left + col + 0.5; i++) winding += crossed[i]!.from < crossed[i]!.to ? 1 : -1;
        if (winding === 0) continue;
        const cell = row * w + col;
        cells[cell] = opacity === 1 ? over(fill, fill, 1) : over(fill, cells[cell] ?? fill, opacity);
      }
    }
  }
  return cells;
}

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
interface Picture {
  readonly x: number;
  readonly y: number;
  readonly palette: readonly string[];
  readonly rows: string;
}

/** As it is kept in Lounge.json: cut to what is drawn, a digit to a cell, "." for nothing, and "=" for the row above again. */
function kept(cells: Cells, [left, top, w]: Frame): Picture {
  const drawn = cells.flatMap((c, i) => (c ? [[i % w, Math.floor(i / w)] as const] : []));
  const [x0, x1, y0, y1] = [Math.min(...drawn.map((d) => d[0])), Math.max(...drawn.map((d) => d[0])), drawn[0]![1], drawn.at(-1)![1]];
  const palette = [...new Set(cells.filter((c) => c !== null))];
  expect(palette.length).toBeLessThanOrEqual(DIGITS.length);
  const rows = Array.from({ length: y1 - y0 + 1 }, (_, r) => cells.slice((y0 + r) * w + x0, (y0 + r) * w + x1 + 1).map((c) => (c ? DIGITS[palette.indexOf(c)]! : '.')).join(''));
  return { x: left + x0, y: top + y0, palette, rows: rows.map((row, i) => (i > 0 && row === rows[i - 1] ? '=' : row)).join('/') };
}

/** One number for a whole picture (FNV-1a over its size and its cells), worked out the same way in Swift. */
function print(cells: Cells, w: number): number {
  let h = 0x811c9dc5;
  const take = (byte: number): void => void (h = Math.imul(h ^ byte, 0x01000193) >>> 0);
  take(w);
  take(cells.length / w);
  for (const cell of cells) for (const byte of [cell === null ? 0 : 1, ...(cell === null ? [0, 0, 0] : rgb(cell))]) take(byte);
  return h;
}

/* ---- The lounge ----------------------------------------------------------------------------------------------- */

/** As much of the lounge as any phone shows: under 200 cells with the camera all the way back, and the floor's last rows are under the panel. */
const ROOM: Frame = [-100, -130, 200, 284];
const stage = (odd: boolean): ReactElement => <Stage label="" screen={null} odd={odd}>{null}</Stage>;

/** The string of lights by itself: what is another color with it than without it. */
function lights(odd: boolean): Cells {
  const without = painted(stage(odd), ROOM, 'lg-string');
  return painted(stage(odd), ROOM).map((c, i) => (c === without[i] ? null : c));
}

const FIELD: Frame = [-60, -60, 120, 120];

const pictures = (): Record<string, Picture> =>
  Object.fromEntries(
    (
      [
        ['room', painted(stage(false), ROOM, 'lg-string'), ROOM],
        ['lights.even', lights(false), ROOM],
        ['lights.odd', lights(true), ROOM],
        ['arrow', painted(<Arrow up={false} />, ROOM), ROOM],
        ['nobody', painted(<NobodySitting x={0} y={0} />, FIELD), FIELD],
        ['sign.even', painted(<SignScreen beat={0} />, SCREEN), SCREEN],
        ['sign.odd', painted(<SignScreen beat={1} />, SCREEN), SCREEN],
        ['daily', painted(<DailyScreen score={null} />, SCREEN), SCREEN],
        ['score', painted(<DailyScreen score={100} />, SCREEN), SCREEN],
        ['dorm', painted(<DormScreen look={null} pieces={[]} />, SCREEN), SCREEN],
        ...PIECE_KEYS.map((kind) => [kind, painted(<PieceArt kind={kind} />, SCREEN), SCREEN] as const),
      ] as const
    ).map(([name, cells, frame]) => [name, kept(cells, frame)]),
  );

const act = ({ pose, over: face, ha }: Act): object => ({ pose, ...(face ? { over: face } : {}), ...(ha ? { ha } : {}) });

const LOUNGE = (): object => ({
  friends: FRIENDS,
  seats: SEATS,
  faceY: FACE_Y,
  paints: BOARD,
  shows: showsFor(true).map((show) => ({ key: show, label: LABEL[show], line: LINES[show] })),
  pieces: PIECE_KEYS.map((kind) => ({ key: kind, name: pieceName(kind), at: pieceAt(kind) })),
  boards: PICTURES.map((rows, i) => ({ rows, order: ORDER[i] })),
  script: SCRIPT.map((beat) => ({ acts: beat.map(act) })),
  party: PARTY.map((beat) => ({ acts: beat.map(act) })),
  pictures: Object.entries(pictures()).map(([name, picture]) => ({ name, ...picture })),
});

/* ---- What the Swift rules are held to ------------------------------------------------------------------------- */

const screenPrint = (drawing: ReactElement): number => print(painted(drawing, SCREEN), SCREEN[2]);
const bools = [false, true] as const;

const NAMES = ['m', 'mo', 'mou', 'mous', 'mousy', 'a', 'ab', 'abc', 'x-ray_9', 'Zed', 'zed', 'pixel_pusher', 'quad-fan-2030', '7', '_', 'nightowl'] as const;

const ANSWERS = (): object => ({
  screens: SCREENS,
  names: NAMES.map((name) => ({ name, look: character.called(name) })),
  placeholders: ['user_0a1b2c', 'user_0a1b2c3d4e', 'USER_0A1B2C', 'user_xyz', 'user_0a1b', 'mous'].map((name) => ({ name, is: platform.isPlaceholderHandle(name) })),
  emails: ['a@b.co', ' a@b.co ', 'a@b', 'a b@c.de', '@b.co', 'a@@b.co', ''].map((text) => ({ text, fits: isLikelyEmail(text) })),
  codes: ['123456', '123 456', '12-34-56', '12345', '1234567', 'abcdef', ''].map((text) => ({ text, digits: cleanCode(text) })),
  requests: [0, 202, 403, 422, 429, 500, 503].map((status) => ({ status, says: requestMessage(status) })),
  entries: [0, 409, 422, 429, 500].map((status) => ({ status, says: codeMessage(status) })),
  unfinished: bools.flatMap((onboarded) => ['mous', 'user_0a1b2c'].map((handle) => ({ onboarded, handle, is: unfinished({ onboarded, handle }) }))),
  steps: bools.flatMap((onboarded) => bools.flatMap((named) => bools.map((phone) => ({ onboarded, named, phone, steps: stepsFor({ onboarded, named }, { phone }) })))),
  places: bools.flatMap((phone) =>
    [null, ...STEPS, 'friends', 'daily', 'nonsense'].flatMap((at) =>
      bools.flatMap((named) =>
        bools.flatMap((phoneVerified) =>
          bools.map((answered) => ({ phone, at, named, phoneVerified, answered, step: stepAt(stepsFor({ onboarded: false, named }, { phone }), at, { named, phoneVerified, answered }) as Step })),
        ),
      ),
    ),
  ),
  shows: bools.flatMap((daily) =>
    Array.from({ length: 140 }, (_, beat) => {
      const { show, into, round } = showAt(beat, showsFor(daily));
      const picture = round % PICTURES.length;
      return { daily, beat, show, into, round, placed: placedBy(picture, into), pieces: piecesBy(into) };
    }),
  ),
  you: Array.from({ length: 24 }, (_, beat) => ({ beat, sat: act(yoursAt(beat, false, false)), happy: act(yoursAt(beat, true, false)), party: act(yoursAt(beat, true, true)) })),
  boards: PICTURES.flatMap((_, picture) => [0, 7, 40, pixelsOf(picture)].map((placed) => ({ picture, placed, print: screenPrint(<Board picture={picture} placed={placed} />) }))),
  snow: [19, 29, 52].map((beat) => ({ beat, print: screenPrint(<Snow beat={beat} />) })),
  confetti: [0, 5, 16].map((beat) => ({ beat, print: print(painted(<Confetti beat={beat} />, ROOM), ROOM[2]) })),
});

describe('first run in the iPhone app', () => {
  it('happens in the site\'s own lounge', async () => {
    await expect(lines(LOUNGE())).toMatchFileSnapshot('../../../ios/Afterclass/Lounge.json');
  });

  it('is held to the site\'s own answers', async () => {
    await expect(lines(ANSWERS())).toMatchFileSnapshot('../../../ios/Checks/start.json');
  });

  it('makes room for the keyboard as a field is touched, and not once iOS says it is up', () => {
    const steps = swift('StartSteps.swift');
    // A field with a touch of its own would take the keyboard first and be stood on by it.
    expect(steps.match(/\bTextField\(/g)).toHaveLength(4);
    expect(steps.match(/\.modifier\(Field\(typing: \$typing, keyboard: keyboard/g)).toHaveLength(4);
    expect(steps.match(/onTapGesture/g)).toHaveLength(1);
    expect(steps).toMatch(/await keyboard\.ask\(\)\s+typing = true/);
    // The first one is asked for once the panel has arrived. After a fixed time it came with the panel a third of the way up.
    expect(swift('Start.swift')).toMatch(/\{ coming = true \} completion: \{ risen = true \}/);
    // It comes in two heights, its row of suggestions last. Followed down to the first, the panel dropped and rose again.
    expect(swift('Start.swift').match(/KeyRoom\.clear\(of: \w+, made: room\(glass: glass, foot: foot\)\)/g)).toHaveLength(2);
  });

  it('keeps the clock readable on every step, whatever is on the TV behind it', () => {
    // Up close, while a name is picked, a white show stood under a white clock: the fade was only there with a keyboard.
    expect(swift('Start.swift')).toMatch(/\.overlay\(alignment: \.top\) \{ Dusk\(clock: safe\.top\) \}/);
  });

  it('says it in the site\'s own words', () => {
    // What each side wrote between quotes or tags, with what is filled in later left open.
    const said = ['start.tsx', 'sign-in.tsx', 'first.tsx', 'texts.tsx', 'lounge.tsx', 'lounge-art.tsx'].map(site).join('\n').replace(/&rsquo;|&apos;/g, "'").replace(/<\/?(?:Link|a)\b[^>]*>/g, '').replace(/\s+/g, ' ');
    const words = ['Start.swift', 'StartFlow.swift', 'StartSteps.swift']
      .map(swift)
      .join('\n')
      .replace(/^\s*\/\/.*$/gm, '')
      .matchAll(/"((?:[^"\\]|\\(?:\([^()]*(?:\([^()]*\))*[^()]*\)|.))*)"/g);
    const lines = [...words].flatMap(([, text]) => text!.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/\\\((?:[^()]|\([^()]*\))*\)/)).map((part) => part.trim()).filter((part) => /[A-Za-z]\S* \S*[A-Za-z]/.test(part));
    expect(lines.length).toBeGreaterThan(40);
    expect(lines.filter((line) => !said.includes(line))).toEqual([]);
  });
});
