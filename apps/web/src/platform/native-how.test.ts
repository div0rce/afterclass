// The cards today's game introduces itself with in the iPhone app (apps/ios/Afterclass/DailyIntro.swift,
// docs/IOS.md §1a) are the site's own: their words, numbers and colors are written here for the Swift checks to
// repeat (apps/ios/Checks/HowChecks.swift). Their scenes are held by native-drawings.test.tsx. After changing a
// card, run `npx vitest run src/platform/native-how.test.ts -u` in apps/web and bring Rules/HowRules.swift in line.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { daily } from '@quad/core';
import { TOPICS } from './howto-topics';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../ios/${path}`, import.meta.url)), 'utf8');

const state = (over: Partial<daily.DailyState>): daily.DailyState => ({
  status: 'ready', day: '2026-12-26', closesAt: '2026-12-27T05:00:00.000Z', campus: 'Example', guest: false,
  prompts: daily.PROMPTS_PER_DAY, seconds: daily.SECONDS_PER_PROMPT, prompt: null, result: null, pays: { play: 30, scoreMax: 20 }, ...over,
});

describe('today\'s game introduces itself in the iPhone app', () => {
  const topic = TOPICS.daily;

  it('with the site\'s own cards', async () => {
    const days = [state({}), state({ seconds: 60, pays: { play: 1250, scoreMax: 2000 } }), state({ status: 'playing' }), state({ status: 'closed' })];
    const cases = days.map((day) => ({
      day,
      due: topic.due(day),
      cards: topic.cards(day).map(({ id, word, line, sub, light }) => {
        const color = light as Readonly<Record<string, string>>;
        return { id, word, line, sub, room: color['--room'], lamp: color['--ht-lamp'] ?? color['--room'] };
      }),
    }));
    await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/how.json');
  });

  it('under the site\'s name, once for each version of them', () => {
    expect(read('Afterclass/DailyIntro.swift')).toContain(`title: "${topic.title}"`);
    expect(read('Afterclass/Rules/HowRules.swift')).toContain(`private var version: Int { ${topic.version} }`);
  });

  it('before the clock starts, and the photographs of the game are of the game', () => {
    const intro = read('Afterclass/DailyIntro.swift');
    // The last key only says so; the game is started when the cards are off the screen.
    expect(intro).toMatch(/fullScreenCover\(isPresented: \$up\) \{\s*guard on else \{ return \}\s*on = false\s*Task \{ await game\.start\(\) \}\s*\} content:/);
    expect(intro).toContain('if Rehearsal.open != nil { return Rehearsal.part?.hasPrefix("how") == true }');
    expect(read('Afterclass/Daily.swift')).toContain('.modifier(DailyIntro(up: $how, game: game, look: account?.card?.look))');
    // A new player on the same phone meets every game anew.
    expect(read('Afterclass/StartFlow.swift')).toMatch(/done = ended\s*How\.startOver\(\)/);
  });
});
