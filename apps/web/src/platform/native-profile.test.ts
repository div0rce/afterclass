// A player's page in the iPhone app (apps/ios/Afterclass/Profile.swift, docs/IOS.md §1a) against the site's: the
// colors, the cuts and the games' own colors are written for it from here, and the screen has the site's words.
// After changing one, run `npx vitest run src/platform/native-profile.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { COVERS } from './covers';
import { CARD_NAME, COLOR_NAME } from './profile-look';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const app = read('../../../ios/Afterclass/Profile.swift');
const page = read('../app/(platform)/u/[handle]/page.tsx');
const site = page + read('./social.tsx') + read('./profile-look.tsx') + read('../app/(platform)/friends/page.tsx');
const hex = (color: string): string => `0x${(color.length === 4 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1)).toUpperCase()}`;

describe('a player\'s page in the iPhone app', () => {
  it('has the site\'s colors and cuts', async () => {
    const colors = Object.entries(platform.PROFILE_COLORS).map(([key, color]) => `        ("${key}", "${COLOR_NAME[key as platform.ProfileColor]}", ${hex(color)}),`);
    const cards = platform.PROFILE_CARDS.map((key) => `        ("${key}", "${CARD_NAME[key]}"),`);
    const games = Object.entries(COVERS).map(([id, cover]) => `        "${id}": ${hex(cover.color)},`);
    const file = [
      '// Written from the site\'s profile looks and game covers by apps/web/src/platform/native-profile.test.ts. Do not',
      '// edit: change them there, then run that test with `-u`.',
      '',
      'enum Looks {',
      '    static let colors: [(key: String, name: String, color: UInt32)] = [',
      ...colors,
      '    ]',
      '',
      '    static let cards: [(key: String, name: String)] = [',
      ...cards,
      '    ]',
      '',
      '    /// Each game\'s own color.',
      '    static let games: [String: UInt32] = [',
      ...games,
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(file).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Looks.swift');
  });

  it('draws every cut', () => {
    for (const cut of platform.PROFILE_CARDS) expect(app).toContain(`"${cut}"`);
  });

  it('says the site\'s words', () => {
    for (const words of [
      'The rest is private', 'Nobody here goes by @', 'Find players', 'Has not played yet', 'No games played yet', 'Pick a game', 'Here since ',
      'You both leave each other’s friends list. They are not told.', 'Neither of you can find, add or invite the other', 'Only you see this.',
      'Report sent', 'They are not told who reported them.', 'Anything a moderator should know', 'Keep it with Afterclass+', 'Your own color', 'RPS calls',
    ]) {
      expect(site, words).toContain(words);
      expect(app, words).toContain(words);
    }
  });

  it('leaves no figure alone on a row, and gives every figure one line', () => {
    const page = read('../../../ios/Afterclass/Profile.swift');
    expect(page).toContain('page.prestige?.spent != nil && calls == nil ? 2 : 3');
    expect(page).toContain('GridItem(.flexible(), spacing: 8), count: across)');
    expect(page).toMatch(/HStack\(alignment: \.firstTextBaseline[^\n]*\n\s*Text\(value\)[^\n]*\n\s*if let of \{ Text\(of\)/);
  });

  it('a link to a player on a page of the site opens the screen in Swift', () => {
    const native = read('../../../ios/Afterclass/Native.swift');
    const [, body = ''] = /func linkHook\([\s\S]*?return """\n([\s\S]*?)\n\s*"""/.exec(native) ?? [];
    const hook = body.replace('\\(root)', 'afterclass.test').replace('\\(list)', "'/friends'").replace('\\(roots)', "'/u/'").replaceAll('\\\\', '\\');
    expect(hook).not.toContain('\\(');
    const opened: string[] = [];
    let click: (event: unknown) => void = () => undefined;
    runInNewContext(hook, {
      URL,
      location: { href: 'https://afterclass.test/feed' },
      window: {
        addEventListener: (_: string, listener: typeof click) => { click = listener; },
        webkit: { messageHandlers: { afterclass: { postMessage: (said: { url: string }) => opened.push(new URL(said.url).pathname) } } },
      },
    });
    const press = (href: string): void => {
      const link = { href, hasAttribute: () => false };
      click({ target: { closest: () => link }, preventDefault() {}, stopImmediatePropagation() {} });
    };
    for (const href of ['/friends', '/u/ada', '/u', '/u/', '/u/ada/more', '/user/ada', '/guilds', 'https://elsewhere.test/u/ada']) press(href);
    expect(opened).toEqual(['/friends', '/u/ada']);
  });
});
