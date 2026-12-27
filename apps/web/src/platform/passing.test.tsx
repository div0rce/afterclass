// Passing in a browser (docs/PASSING.md §9): every state of the page, and that the iPhone's screen says
// the same words and draws the same hallway.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { character, type passing } from '@quad/core';
import { HALL, HALL_H, HALL_W, SPOTS, WALL } from './passing-art';
import { Hall, SAID } from './passing';

const ios = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../ios/${file}`, import.meta.url)), 'utf8');
const [mine, ...others] = character.STARTERS as readonly [string, ...string[]];
const someone = (i: number, days = 1): passing.PassedPlayer => ({
  player: { handle: `player${i}`, look: others[i % others.length]! } as passing.PassedPlayer['player'],
  day: '2026-12-25',
  days,
});
/** How many people stand in the picture: each has one floor shadow. */
const standing = (html: string): number => html.split('h20v2h-20z').length - 1;

describe('the page', () => {
  it('off, says what a pass is, where it runs, and shows two people', () => {
    const html = renderToStaticMarkup(<Hall look={mine} on={false} passed={[]} />);
    expect(html).toContain(SAID.what);
    expect(html).toContain('It runs in the iPhone app.');
    expect(standing(html)).toBe(2);
  });

  it('on with nobody yet, shows only the player: no made-up passer', () => {
    const html = renderToStaticMarkup(<Hall look={mine} on passed={[]} />);
    expect(html).toContain(SAID.nobody);
    expect(html).toContain(SAID.later);
    expect(standing(html)).toBe(1);
  });

  it('lists who passed, with a real count, and links each one', () => {
    const html = renderToStaticMarkup(<Hall look={mine} on passed={[someone(0), someone(1, 3)]} />);
    expect(html).toContain('<span class="pg-number">2</span>');
    expect(html).toContain('href="/u/player0"');
    expect(html).toContain('Passed on 3 days');
    expect(html.match(/Passed on/g)).toHaveLength(1);
    expect(standing(html)).toBe(3);
  });

  it('a full day of passes fits the picture and is counted whole', () => {
    const html = renderToStaticMarkup(<Hall look={mine} on passed={Array.from({ length: 40 }, (_, i) => someone(i))} />);
    expect(standing(html)).toBe(SPOTS.length);
    expect(html).toContain('<span class="pg-number">40</span>');
  });
});

describe('the iPhone\'s screen', () => {
  it('says the same words', () => {
    const screen = ios('Afterclass/PassingRoom.swift');
    for (const words of Object.values(SAID)) expect(screen).toContain(`"${words}"`);
  });

  it('is asked for on the phone, and only there', () => {
    expect(ios('Afterclass/PassingLine.swift')).toContain('"POST", "/api/v1/passing")');
    expect(readFileSync(fileURLToPath(new URL('./passing.tsx', import.meta.url)), 'utf8')).not.toContain("'POST'");
  });

  it('can be turned off in Settings, in the same words, only while it is on', () => {
    const [app, site] = [ios('Afterclass/Settings.swift'), readFileSync(fileURLToPath(new URL('./passing.tsx', import.meta.url)), 'utf8')];
    for (const text of [app, site]) expect(text).toContain('Players you walk past see your name and character a few hours later.');
    expect(app).toContain('if passing { Part(title: "Passing")');
    expect(app).toContain('PassingLine.shared.turnOff(');
    expect(app).not.toContain('PassingLine.shared.turnOn(');
  });

  it('keeps every wide key clear of the back key, however long the list and small the phone', () => {
    // Dec 26: "Turn off passing" came to rest under it.
    const screen = ios('Afterclass/PassingRoom.swift');
    const wide = screen.match(/Pill(\.quiet)?\(wide: true\)\)/g) ?? [];
    expect(wide.length).toBeGreaterThan(0);
    expect(screen.match(/Pill(\.quiet)?\(wide: true\)\)\.besideBack\(\)/g)).toHaveLength(wide.length);
    const frame = ios('Afterclass/Screens.swift');
    expect(frame).toContain('.padding(.horizontal, Lane.beside)');
    expect(frame).toContain('BackKey { dismiss() }.padding(Lane.edge)');
    expect(frame).toContain('.frame(width: Lane.key, height: Lane.key)');
    expect(frame).toContain('.padding(.horizontal, Lane.margin)');
    // The smallest iPhone is photographed with a longer list than the glass holds.
    expect(readFileSync(fileURLToPath(new URL('../../../../scripts/ios/pictures.mjs', import.meta.url)), 'utf8')).toContain('swift-passing-many-${size}');
  });

  it('carries codes while the app is open and picks up again when iOS starts it', () => {
    expect(ios('Afterclass/Shell.swift')).toContain('.modifier(PassingCarried())');
    expect(ios('Afterclass/AfterclassApp.swift')).toContain('Passing.shared.resume()');
  });

  it('stops when the session ends even if the tabs disappear and a request answers later', () => {
    const session = ios('Afterclass/Session.swift');
    const line = ios('Afterclass/PassingLine.swift');
    expect(session).toMatch(/PassingLine\.shared\.signedIn\(as: nil\)[\s\S]*?changed\(\)/);
    expect(session).toContain('PassingLine.shared.signedIn(as: account.authenticated ? account.card?.handle : nil)');
    const change = line.split('func signedIn(')[1]?.split('\n    }')[0];
    expect(change).toContain('quiet()');
    expect(change).toContain('running?.cancel()');
    expect(line).toMatch(/func quiet\(\) \{\s+phone\.stop\(\)\s+codesAt = nil/);
    const codes = line.split('func fetchCodes(')[1]?.split('\n    }')[0];
    expect(codes).toMatch(/await API\.shared\.send[\s\S]*guard asked == session[\s\S]*phone\.start/);
    const phone = ios('Afterclass/Passing.swift');
    expect(phone).toContain('guard manager === peripheral, book != nil, error == nil');
    expect(phone).toContain('guard asking[phone.identifier] === phone');
  });

  it('draws the same hallway (-u writes it again)', async () => {
    const hex = (color: string): string => `0x${color.slice(1).toUpperCase()}`;
    const swift = [
      '// Written from the site\'s own hallway (apps/web/src/platform/passing-art.tsx) by passing.test.tsx beside it.',
      '// Do not edit: change it there, then run that test with `-u`.',
      'import CoreGraphics',
      '',
      'enum Corridor {',
      '    struct Block {',
      '        let x, y, w, h: CGFloat',
      '        let color: UInt32',
      '        var opacity = 1.0',
      '    }',
      '    struct Spot {',
      '        /// The middle of the person, and their soles.',
      '        let x, feet: CGFloat',
      '    }',
      '',
      `    static let width: CGFloat = ${HALL_W}`,
      `    static let height: CGFloat = ${HALL_H}`,
      `    static let wall: UInt32 = ${hex(WALL)}`,
      '',
      '    /// Back to front.',
      '    static let blocks: [Block] = [',
      ...HALL.map(([x, y, w, h, fill, opacity]) => `        Block(x: ${x}, y: ${y}, w: ${w}, h: ${h}, color: ${hex(fill)}${opacity === undefined ? '' : `, opacity: ${opacity}`}),`),
      '    ]',
      '',
      '    /// The player first, then whoever they passed.',
      '    static let spots: [Spot] = [',
      ...SPOTS.map(([x, feet]) => `        Spot(x: ${x}, feet: ${feet}),`),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Corridor.swift');
  });
});
