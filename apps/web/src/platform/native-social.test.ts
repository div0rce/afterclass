// Friends and scores in the iPhone app (apps/ios/Afterclass/Friends.swift and Scores.swift, docs/IOS.md §1a) against the site's: the games'
// names are written for it from the registry, a day has the site's words, and so has the screen. After changing
// one, run `npx vitest run src/platform/native-social.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GAMES, currentGame, listTenants, nameOf } from '@quad/config';
import { dayLabel, monthOf } from './social';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const swift = read('../../../ios/Afterclass/Friends.swift') + read('../../../ios/Afterclass/People.swift');
const site = read('../app/(platform)/friends/page.tsx') + read('./social.tsx');

describe('the invite link in the iPhone app', () => {
  it('keeps every wide button clear of the back key', () => {
    const wide = read('../../../ios/Afterclass/Invite.swift').split('\n').filter((line) => line.includes('Button(') && line.includes('wide: true'));
    expect(wide).toHaveLength(2);
    for (const line of wide) expect(line).toMatch(/\.besideBack\(\)$/);
  });
});

describe('friends in the iPhone app', () => {
  it('knows the games by the site\'s names', async () => {
    // A game for adults goes by the app's name for it, and the site's is nowhere in the app (ADR-0062).
    const names = GAMES.map((g) => `        ${JSON.stringify(g.id)}: ${JSON.stringify(nameOf(g.id, true))},`).join('\n');
    const campuses = listTenants().filter((t) => t.status === 'active').map((t) => `        (${JSON.stringify(t.slug)}, ${JSON.stringify(t.publicTitle)}),`).join('\n');
    const file = `// Written from the site's game registry by apps/web/src/platform/native-social.test.ts. Do not edit: change it there,\n// then run that test with \`-u\`.\n\nenum Games {\n    /// The game friends are invited to.\n    static let current = ${JSON.stringify(currentGame().id)}\n    static let names: [String: String] = [\n${names}\n    ]\n    /// The campuses a visitor can look at.\n    static let campuses: [(slug: String, title: String)] = [\n${campuses}\n    ]\n}\n`;
    await expect(file).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Games.swift');
    for (const game of GAMES.filter((g) => g.appName)) expect(file, game.id).not.toContain(game.name);
  });

  it('says a day as the site does', async () => {
    const now = '2026-12-26T00:30:00.000Z';
    const days = ['2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24', '2026-11-28', '2026-03-05', '2026-02-20', '2025-12-31'].map((day) => ({ day, label: dayLabel(day, Date.parse(now)) }));
    const months = ['2026-11-20', '2025-01-01T00:00:00.000Z'].map((day) => ({ day, label: monthOf(day) }));
    await expect(`${JSON.stringify({ now, days, months }, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/days.json');
  });

  it('says the site\'s words', () => {
    for (const words of ['You both leave each other’s friends list. They are not told.', 'You stop being friends, and neither of you can find, add or invite the other. They are not told. You can unblock them here later.', 'Find a player by username', 'Wants to be friends (', 'Waiting on them (', 'Nobody here yet', 'Get your invite link', 'Request cancelled.', ' are friends.']) {
      expect(site, words).toContain(words);
      expect(swift, words).toContain(words);
    }
  });

  it('says the scores in the site\'s words', () => {
    const page = read('./scores.tsx');
    const app = read('../../../ios/Afterclass/Scores.swift');
    const listed = (name: string): string[] => {
      const body = page.slice(page.indexOf(`const ${name}`)).split('};')[0] ?? '';
      return [...body.slice(body.indexOf('{')).matchAll(/: '([^']+)'/g)].map((m) => m[1] ?? '');
    };
    const words = ['SCOPES', 'PERIODS', 'NOBODY', 'HOW'].flatMap(listed);
    expect(words).toHaveLength(17);
    for (const line of [...words, 'Sign in to see this board', 'You are not in a crew yet', 'Add friends to see how you compare', 'You are not on this board yet. ', 'Load more', 'See what unlocks', 'Find a crew', 'Open the arcade']) {
      expect(page, line).toContain(line);
      expect(app, line).toContain(line);
    }
  });

  it('says achievements and invites in the site\'s words', () => {
    const pages: ReadonlyArray<readonly [string, string, readonly string[]]> = [
      ['../app/(platform)/achievements/page.tsx', 'Achievements', ['Points', 'Unlocked', 'Secret', 'Keep playing to find out what this is.', 'A collectible', 'under 1%', ' · held by ']],
      ['./invite.tsx', 'Invite', ['Lifetime track', 'Friends you brought in', 'Your link', 'Open seat', 'Yet to play', 'joined Afterclass through you', ' is between seasons. Your link counts when the next one opens.', 'New to Afterclass', 'Joined you in ', 'Text a friend', ' with me on Afterclass:', 'Come play on Afterclass with me:', 'Each new player: ']],
    ];
    for (const [page, app, words] of pages) {
      const web = read(page).toLowerCase();
      const phone = read(`../../../ios/Afterclass/${app}.swift`).toLowerCase();
      for (const line of words) {
        expect(web, line).toContain(line.toLowerCase());
        expect(phone, line).toContain(line.toLowerCase());
      }
    }
  });

  it('leads from an achievement and an empty board to where the site does', () => {
    const pairs = (text: string): string[] => [...text.matchAll(/label: ["']([^"']+)["'], (?:href|path): ["']([^"']+)["']/g)].map((m) => `${m[1]} ${m[2]}`).sort();
    const places = read('../app/(platform)/achievements/page.tsx').match(/const PLACES[\s\S]*?};/)?.[0] ?? '';
    expect(pairs(places)).toHaveLength(4);
    expect(pairs(read('../../../ios/Afterclass/Achievements.swift'))).toEqual(pairs(places));
    const keys = read('./scores.tsx').match(/function firstKey[\s\S]*?\n}/)?.[0] ?? '';
    // The app has no address for Quad here: its board leads to the arcade, where Quad is.
    expect(pairs(read('../../../ios/Afterclass/Scores.swift'))).toEqual(pairs(keys).filter((one) => one !== 'Open the arcade /arcade'));
  });

  it('gives a group of achievements the site\'s medal', () => {
    const pairs = (text: string): string[] => [...text.matchAll(/"?(\w+)"?: ["'](\w+)["']/g)].map((m) => `${m[1]} ${m[2]}`);
    const web = read('../app/(platform)/achievements/page.tsx').match(/const MEDALS.*?= (\{.*?\});/)?.[1] ?? '';
    const phone = read('../../../ios/Afterclass/Achievements.swift').match(/static let icons = (\[.*?\])/)?.[1] ?? '';
    expect(pairs(web).length).toBeGreaterThan(4);
    expect(pairs(phone)).toEqual(pairs(web));
  });
});
