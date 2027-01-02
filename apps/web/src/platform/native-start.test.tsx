// The iPhone app has first run of its own (docs/IOS.md §1l). The places it happens in, who is in them and what they do
// are written here from the site's (first-beat.ts, first-scene.tsx, first-people.tsx), and so is a list of answers its
// rules are held to: CI works each one out in Swift and compares (apps/ios/Checks/StartChecks.swift). After changing a
// place, a step or its words, run `npx vitest run src/platform/native-start.test.tsx -u` in apps/web.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { character, platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { cleanCode, codeMessage, isLikelyEmail, requestMessage } from '@/auth/auth-client';
import { nobodyWhole, picksOf } from './character';
import { SCREENS } from './first';
import { PARTY, PIECE_KEYS, PLACES, SCRIPT, piecesBy, placeAt, yoursAt, type Act } from './first-beat';
import { BENCH, CUSHIONS, HEADSIGN, PIECE_AT, PIECE_NAME, YOUR_RUG, YOUR_SEAT } from './first-scene';
import { FRIENDS } from './regulars';
import { STEPS, stepAt, stepsFor, unfinished, type Step } from './setup';
import { LINES } from './start';

const swift = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../ios/Afterclass/${file}`, import.meta.url)), 'utf8');
const site = (file: string): string => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
/** One line to a thing in a list, so a change reads as a change. */
const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

/* ---- The places --------------------------------------------------------------------------------------------- */

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A picture as it is kept in First.json: a digit to a cell, "." for nothing, and "=" for the row above again. */
function kept({ w, h, cells }: character.Picture): { readonly palette: readonly string[]; readonly rows: string } {
  const palette = [...new Set(cells.filter((c) => c !== null))];
  expect(palette.length).toBeLessThanOrEqual(DIGITS.length);
  const rows = Array.from({ length: h }, (_, y) => cells.slice(y * w, (y + 1) * w).map((c) => (c ? DIGITS[palette.indexOf(c)]! : '.')).join(''));
  return { palette, rows: rows.map((row, i) => (i > 0 && row === rows[i - 1] ? '=' : row)).join('/') };
}

const act = ({ pose, over: face, ha }: Act): object => ({ pose, ...(face ? { over: face } : {}), ...(ha ? { ha } : {}) });

const BOOK = (): object => ({
  friends: FRIENDS,
  places: PLACES.map((key) => ({ key, line: LINES[key] })),
  bench: BENCH,
  cushions: CUSHIONS,
  seat: YOUR_SEAT,
  rug: YOUR_RUG,
  sign: HEADSIGN,
  pieces: PIECE_KEYS.map((key) => ({ key, name: PIECE_NAME[key], at: PIECE_AT[key] })),
  script: SCRIPT.map((beat) => ({ acts: beat.map(act) })),
  party: PARTY.map((beat) => ({ acts: beat.map(act) })),
  nobody: (['sit', 'stand'] as const).map((name) => ({ name, ...kept(nobodyWhole(name)) })),
});

/* ---- What the Swift rules are held to ------------------------------------------------------------------------- */

/** One number for a picture (FNV-1a over its size and its colors), worked out the same way in Swift. */
function print({ w, h, cells }: character.Picture): number {
  let sum = 0x811c9dc5;
  const take = (byte: number): void => void (sum = Math.imul(sum ^ byte, 0x01000193) >>> 0);
  take(w);
  take(h);
  for (const cell of cells) for (const byte of cell ? [1, ...[1, 3, 5].map((at) => parseInt(cell.slice(at, at + 2), 16))] : [0, 0, 0, 0]) take(byte);
  return sum;
}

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
  unfinished: bools.flatMap((onboarded) => bools.flatMap((ageLine) => ['mous', 'user_0a1b2c'].map((handle) => ({ onboarded, ageLine, handle, is: unfinished({ onboarded, handle, ageLine }) })))),
  steps: bools.flatMap((onboarded) => bools.flatMap((named) => bools.flatMap((ageLine) => bools.map((phone) => ({ onboarded, named, ageLine, phone, steps: stepsFor({ onboarded, named, ageLine }, { phone }) }))))),
  // Somebody new, and somebody back for everything there is to be back for.
  places: bools.flatMap((onboarded) =>
    bools.flatMap((phone) =>
      [null, ...STEPS, 'friends', 'daily', 'nonsense'].flatMap((at) =>
        bools.flatMap((ageLine) =>
          bools.flatMap((named) =>
            bools.flatMap((phoneVerified) =>
              bools.map((answered) => ({ onboarded, phone, at, ageLine, named, phoneVerified, answered, step: stepAt(stepsFor({ onboarded, named: false, ageLine: false }, { phone }), at, { ageLine, named, phoneVerified, answered }) as Step })),
            ),
          ),
        ),
      ),
    ),
  ),
  opening: Array.from({ length: 80 }, (_, beat) => ({ beat, ...placeAt(beat), pieces: piecesBy(placeAt(beat).into) })),
  you: Array.from({ length: 24 }, (_, beat) => ({ beat, sat: act(yoursAt(beat, false, false)), happy: act(yoursAt(beat, true, false)), party: act(yoursAt(beat, true, true)) })),
  // The flat picture of every friend, as they play; nobody; and a few who are named above.
  people: [
    ...FRIENDS.map((look) => ({ look, pose: 'play', print: print(character.figure(picksOf(look), 'big', 'play')) })),
    { look: character.STARTERS[0]!, pose: 'sit', print: print(character.figure(picksOf(character.STARTERS[0]!), 'big', 'sit')) },
    ...(['sit', 'stand'] as const).flatMap((pose) => [
      { look: null, pose, print: print(nobodyWhole(pose)) },
      ...NAMES.slice(0, 4).map((name) => ({ look: character.called(name), pose, print: print(character.figure(picksOf(character.called(name)), 'big', pose)) })),
    ]),
  ],
});

describe('first run in the iPhone app', () => {
  it('happens in the site\'s own places', async () => {
    await expect(lines(BOOK())).toMatchFileSnapshot('../../../ios/Afterclass/First.json');
  });

  it('is drawn with the site\'s own pictures', () => {
    const sum = (file: string): string => createHash('sha256').update(readFileSync(fileURLToPath(new URL(file, import.meta.url)))).digest('hex');
    for (const name of ['stop-phone', 'cabin-phone', 'room-phone', ...PIECE_KEYS.map((piece) => `room-phone-${piece}`), 'town']) {
      expect(sum(`../../../ios/Afterclass/First/first-${name}.png`), name).toBe(sum(`./first/${name}.png`));
    }
  });

  it('draws its people flat, from the one place every other screen has them from', () => {
    const scene = swift('FirstScene.swift');
    expect(scene).toContain('Cast.image(Cast.person(look, over), .big, pose, key: Cast.key(look, over))');
    // A picture of theirs is made in that one function, and nothing is done to it there or laid over it after.
    expect(scene.match(/Firsts\.person\(/g)).toHaveLength(1);
    expect(scene).toMatch(/Image\(uiImage: Firsts\.person\(look, over, pose\)\)\s+\.interpolation\(\.none\)\s+\.resizable\(\)\s+\.frame\([^\n]+\)\s+\.shadow\([^\n]+\)\s+\.offset\([^\n]+\)\s+\}/);
  });

  it('has somebody new in the seat with every letter of a name, and the player from there to the last screen', () => {
    const seats = /var seat: FirstScene\.Seat \{([\s\S]*?)\n        \}\n/.exec(swift('StartFlow.swift'))![1]!;
    expect(seats).toContain('return .taken(look: Cast.art.called(typed, from: Making.rules.book.starters))');
    expect(seats).not.toContain('case .done');
    expect(seats).toContain('default: return account?.card?.look.map { .taken(look: $0) } ?? .nobody');
  });

  it('is laid out and timed as the site has it', () => {
    const [rules, css] = [swift('Rules/FirstRules.swift'), site('first-scene.css')];
    const floors = [...css.matchAll(/--fs-floor: (\d+);/g)].map((m) => Number(m[1]));
    // A wide window's, then a phone's, the room's, and with a keyboard up.
    expect(floors).toEqual([205, 185, 215, 125]);
    expect(rules).toContain('typing ? 125.0 : place == .room ? 215 : 185');
    expect(css).toContain('calc(54cqh - 28 * var(--u) * var(--fs-z))');
    expect(rules).toContain('y: seen * 0.54 - 28 * u * 1.6667, zoom: 1.6667');
    expect(css).toMatch(/max-width: 374px\) \{\s*\.fs \{\s*--u: calc\(100vw \/ 380\)/);
    expect(rules).toContain('width <= 374 ? width / 380 : 1');
    const beat = site('first-beat.ts');
    for (const [was, now] of [[/BEAT_MS = (\d+)/, /static let beat = ([\d.]+)/], [/PLACE_BEATS = (\d+)/, /static let stay = (\d+)/], [/STILL = (\d+)/, /static let still = (\d+)/], [/PARTY_BEATS = (\d+)/, /static let cheer = (\d+)/]] as const) {
      const [a, b] = [Number(was.exec(beat)![1]), Number(now.exec(rules)![1])];
      expect(b, String(now)).toBe(was.source.includes('_MS') ? a / 1000 : a);
    }
    // And it is painted the same: the panel's cream, its ink, and the bus's red.
    const look = site('start.css');
    for (const [name, color] of [['night', '#f4f1e8'], ['deck-2', '#e6dfcd'], ['dim', '#565a75'], ['good', '#0f7a44'], ['bad', '#b3122b'], ['st-red', '#d8203a'], ['st-edge', '#8c1024']]) {
      expect(look).toContain(`--${name}: ${color};`);
      expect(swift('Start.swift')).toContain(`0x${color!.slice(1).toUpperCase()}`);
    }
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

  it('keeps the clock readable on every step: dark numbers over the day, light ones over the night', () => {
    expect(swift('FirstScene.swift')).toContain('.preference(key: Daylight.self, value: here != .room)');
    expect(swift('Shell.swift')).toContain('.preferredColorScheme(day ? .light : .dark)');
    // Set outside of it again, the app's own scheme would win.
    expect(swift('AfterclassApp.swift')).not.toContain('preferredColorScheme');
  });

  it('says it in the site\'s own words', () => {
    // What each side wrote between quotes or tags, with what is filled in later left open.
    const said = ['start.tsx', 'sign-in.tsx', 'first.tsx', 'texts.tsx', 'first-scene.tsx'].map(site).join('\n').replace(/&rsquo;|&apos;/g, "'").replace(/<\/?(?:Link|a)\b[^>]*>/g, '').replace(/\s+/g, ' ');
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
