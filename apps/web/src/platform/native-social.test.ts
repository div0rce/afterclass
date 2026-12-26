// Friends in the iPhone app (apps/ios/Afterclass/Friends.swift, docs/IOS.md §1a) against the site's: the games'
// names are written for it from the registry, a day has the site's words, and so has the screen. After changing
// one, run `npx vitest run src/platform/native-social.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GAMES, currentGame } from '@quad/config';
import { dayLabel } from './social';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const swift = read('../../../ios/Afterclass/Friends.swift') + read('../../../ios/Afterclass/People.swift');
const site = read('../app/(platform)/friends/page.tsx') + read('./social.tsx');

describe('friends in the iPhone app', () => {
  it('knows the games by the site\'s names', async () => {
    const names = GAMES.map((g) => `        ${JSON.stringify(g.id)}: ${JSON.stringify(g.name)},`).join('\n');
    const file = `// Written from the site's game registry by apps/web/src/platform/native-social.test.ts. Do not edit: change it there,\n// then run that test with \`-u\`.\n\nenum Games {\n    /// The game friends are invited to.\n    static let current = ${JSON.stringify(currentGame().id)}\n    static let names: [String: String] = [\n${names}\n    ]\n}\n`;
    await expect(file).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Games.swift');
  });

  it('says a day as the site does', async () => {
    const now = '2026-12-26T00:30:00.000Z';
    const days = ['2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24', '2026-11-28', '2026-03-05', '2026-02-20', '2025-12-31'].map((day) => ({ day, label: dayLabel(day, Date.parse(now)) }));
    await expect(`${JSON.stringify({ now, days }, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/days.json');
  });

  it('says the site\'s words', () => {
    for (const words of ['You both leave each other’s friends list. They are not told.', 'You stop being friends, and neither of you can find, add or invite the other. They are not told. You can unblock them here later.', 'Find a player by username', 'Wants to be friends (', 'Waiting on them (', 'Nobody here yet', 'Get your invite link', 'Request cancelled.', ' are friends.']) {
      expect(site, words).toContain(words);
      expect(swift, words).toContain(words);
    }
  });
});
