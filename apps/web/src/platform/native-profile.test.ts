// A player's page in the iPhone app (apps/ios/Afterclass/Profile.swift, docs/IOS.md §1a) against the site's: the
// colors, the cuts and the games' own colors are written for it from here, and the screen has the site's words.
// After changing one, run `npx vitest run src/platform/native-profile.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { COVERS } from './covers';
import { MEDALS } from './profile-card';
import { CARD_NAME, COLOR_NAME } from './profile-look';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const card = read('../../../ios/Afterclass/ProfileCard.swift');
const app = read('../../../ios/Afterclass/Profile.swift') + card;
const site = (read('./profile-page.tsx') + read('./profile-card.tsx') + read('./social.tsx') + read('./profile-look.tsx')).replace(/\s+/g, ' ');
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
      '',
      '    /// The medal a badge wears, by the part of Afterclass it was won in.',
      `    private static let medals = [${Object.entries(MEDALS).map(([part, icon]) => `"${part}": "${icon}"`).join(', ')}]`,
      '',
      '    static func medal(_ badge: String) -> String {',
      '        let part = badge.prefix { $0 != "." }',
      '        return medals[String(part.hasSuffix("s") ? part.dropLast() : part)] ?? "star"',
      '    }',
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
      'The rest is for friends.', 'Nobody here goes by @', 'Find players', 'No games yet.', 'Play something and it lands here', 'Here since ', 'Last played ', 'Days played',
      'You both leave each other’s friends list. They are not told.', 'Neither of you can find, add or invite the other', 'Only you see this.', 'Instagram @', 'You: ',
      'Report sent', 'They are not told who reported them.', 'Anything a moderator should know', 'RPS calls', 'Tickets spent', 'Make it you', 'Style your character', 'Campus ambassador, ', ', earned by spending tickets',
      'Edit profile', 'Name', 'About you', 'Your own color', 'Plain', 'Keep this look with Afterclass+', 'Cancel', 'Challenge', 'You already challenged @', 'Room', 'Your account', 'Settings', 'Sign out', 'Remove friend', 'Report', 'Block',
    ]) {
      expect(site, words).toContain(words);
      expect(app, words).toContain(words);
    }
  });

  it('has the room across the top, and a banner over it', () => {
    for (const source of [card, read('./profile-card.tsx')]) {
      expect(source).toMatch(/\/api\/v1\/rooms\/[^\s]*\/picture/);
      expect(source).toContain('limited');
    }
    // As close as on the site, and cut as tall.
    expect(card).toContain(`close: CGFloat = ${/close=\{([\d.]+)\}/.exec(read('./profile-card.tsx'))![1]}`);
    expect(card).toContain(`seam: CGFloat { ${/--pc-seam: clamp\((\d+)px/.exec(read('./profile-card.css'))![1]} }`);
  });

  it('lets a name and a line be as long as the site does', () => {
    const look = read('./profile-look.tsx');
    expect(card).toContain(`most = ${/const BIO = (\d+)/.exec(look)![1]}`);
    expect(card).toContain(`field("Name", $draft.name, limit: ${/maxLength=\{(\d+)\}/.exec(look)![1]})`);
  });

  it('gives every figure one line', () => {
    expect(card).toMatch(/HStack\(alignment: \.firstTextBaseline[^\n]*\n\s*Text\(value\)[^\n]*\n\s*if let of \{ Text\(of\)/);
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
