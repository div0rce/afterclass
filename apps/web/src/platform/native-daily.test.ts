// Today's game in the iPhone app (apps/ios/Afterclass/Daily.swift, docs/IOS.md §1a) against the site's: the
// clock, the tiles, the words under an answer and the reminder's hour are worked out here for many cases and
// written for the Swift checks to repeat (apps/ios/Checks/DailyChecks.swift). After changing one of them, run
// `npx vitest run src/platform/native-daily.test.ts -u` in apps/web and bring Rules/DailyRules.swift in line.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { daily, push } from '@quad/core';
import { answerNote, quitCost, secondsLeft, shareUrl } from './daily';
import { REMINDER, REMIND_BLOCKED, REMIND_LINE, remindTime } from './native';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const swift = read('../../../ios/Afterclass/Daily.swift');
const rules = read('../../../ios/Afterclass/Rules/DailyRules.swift');
const page = read('./daily.tsx');

const DEADLINE = '2026-12-25T18:00:10.250Z';
const answer = (over: Partial<daily.DailyAnswerView>): daily.DailyAnswerView => ({ position: 1, kind: 'fact', prompt: 'Name a bus stop.', typed: 'scott hall', answer: 'Scott Hall', unlisted: false, addedLate: false, points: 40, ...over });

describe('today\'s game in the iPhone app', () => {
  it('is held to the site\'s own answers', async () => {
    const clock = [-5000, 0, 1, 999, 1000, 4500, 9999, 10_250, 60_000].map((before) => {
      const now = Date.parse(DEADLINE) - before;
      return { now: new Date(now).toISOString(), left: secondsLeft(DEADLINE, now, 10) };
    });
    const answers = [answer({}), answer({ count: 3, players: 41 }), answer({ typed: null, answer: null, points: 0 }), answer({ answer: null, unlisted: true, points: 0 }), answer({ unlisted: true, addedLate: true })].map((view) => ({ view, note: answerNote(view) }));
    const zones = ['America/New_York', 'Asia/Tokyo', 'Europe/London', 'Pacific/Honolulu'];
    const reminders = zones.flatMap((zone) =>
      ['2026-12-25T05:10:00.000Z', '2026-12-25T08:30:00.000Z', '2026-12-25T12:00:00.000Z', '2026-12-25T18:00:00.000Z', '2026-12-26T03:59:00.000Z', '2026-03-08T04:00:00.000Z'].flatMap((finished) => {
        const opens = new Date(Date.parse(finished.slice(0, 10)) + 29 * 3600_000).toISOString();
        const held = new Date(Date.parse(opens) + 5 * 3600_000).toISOString();
        return [null, held, finished].map((kept) => ({ zone, finished, opens, held: kept, due: remindTime(new Date(finished), new Date(opens), kept, zone).toISOString() }));
      }),
    );
    const cases = {
      deadline: DEADLINE,
      clock,
      low: [5, 7, 10, 15, 60].map((seconds) => ({ seconds, low: daily.lowSeconds(seconds) })),
      tiers: [0, 1, 39, 40, 69, 70, 89, 90, 100].map((points) => ({ points, tier: daily.tier(points) })),
      answers,
      link: shareUrl('https://afterclass.lol', 'rutgers'),
      reminders,
    };
    await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/daily.json');
  });

  it('says the site\'s words', () => {
    for (const words of ['Say what nobody else says.', 'Not open on this campus yet.', 'No game today. Back tomorrow.', 'Open the arcade', 'That one came in after the clock. It counts as no answer.', 'Next prompt', 'Lock in', 'What the campus said', 'Standings', 'Nobody landed an answer on the list.', 'Nobody is on this board yet.', 'None of your friends played that day.', 'Nobody in your crew played that day.']) {
      expect(page, words).toContain(words);
      expect(swift, words).toContain(words);
    }
    expect(rules).toContain(`static let line = "${REMIND_LINE}"`);
    expect(rules).toContain(`static let detail = "${push.ASK_DETAIL}"`);
    expect(rules).toContain(`static let blocked = "${REMIND_BLOCKED}"`);
    expect(rules).toContain(`static let body = "${REMINDER.body}"`);
    expect(rules).toContain(`static let path = "${REMINDER.path}"`);
  });

  it('shows a failed answer and resumes the same clock when the server still has that prompt open', () => {
    const play = swift.split('private struct DailyPlay: View')[1]?.split('private struct DailyBubble')[0] ?? '';
    expect(play).toContain('Notice(text: refusal.message, tone: .bad)');
    expect(play).toMatch(/await game\.answer[\s\S]*guard game\.state\?\.prompt == prompt else \{ return \}\s+attempt\.retry\(\)/);
    expect(play).toContain('.task(id: attempt.sending)');
    expect(play).toContain('Daily.left(until: deadline, now: Date(), of: prompt.seconds)');
    expect(play).toContain('lock(automatic: true)');
  });

  it('asks before a game in play is left, in the site\'s two lines, and keeps the question up from prompt to prompt', () => {
    const prompt: daily.DailyPromptView = { position: 2, of: 5, kind: 'fact', text: 'Name a bus stop.', deadline: DEADLINE, seconds: 10 };
    // Not in play before the first prompt and after the last.
    expect(quitCost(null)).toBeNull();
    for (const status of ['ready', 'done', 'closed'] as const) expect(quitCost({ status }), status).toBeNull();
    const onClock = quitCost({ status: 'playing', prompt }) ?? '';
    const between = quitCost({ status: 'playing' }) ?? '';
    // A prompt that timed out holds the next one (docs/DAILY.md §1): the two moments cost different things.
    expect(onClock).toBe('The prompt on the clock gets no answer.');
    expect(between).toBe('The rest wait for you until midnight.');
    for (const line of [onClock, between]) expect(line.split(' ').length, line).toBeLessThanOrEqual(8);
    expect(swift).toContain(`static let onClock = "${onClock}"`);
    expect(swift).toContain(`static let between = "${between}"`);

    // The app: the room is in play for the whole game, and the question is the game's, not the prompt's,
    // whose view is drawn anew for each one (`.id(prompt.position)`).
    expect(swift).toContain('.inPlay(game.playing, as: "/daily")');
    const play = swift.split('private struct DailyPlay: View')[1]?.split('private struct DailyAsk: View')[0] ?? '';
    expect(play).toContain('.quitAsk($asking, cost: state.prompt == nil ? Self.between : Self.onClock) { dismiss() }');
    expect(play).toContain('DailyAsk(prompt: prompt, game: game) { asking = true }.id(prompt.position)');
    expect(play).toContain('QuitMark { asking = true }');
    const ask = swift.split('private struct DailyAsk: View')[1]?.split('private struct DailyBubble')[0] ?? '';
    expect(ask).toContain('QuitMark(press: quit)');
    expect(swift).not.toContain('QuitKey(');

    // The site: one key for the whole game, outside the prompt's card, and none when the game is played
    // over another screen, whose cross is the key there.
    const room = page.split('export function DailyRoom')[1] ?? '';
    expect(room).toContain('useInPlay(cost !== null)');
    expect(room).toMatch(/\{inPlace \? null : \(\s*<QuitKey className="daily-quit" cost=\{cost\}/);
    expect(page.split('function PromptCard')[1]?.split('export function answerNote')[0]).not.toContain('QuitKey');
    const here = read('./daily-here.tsx');
    expect(here).toContain('<QuitKey className="daily-close" cost={cost} onQuit={close}>');
    // Back in the middle of a game steps forward onto the game's one entry again, and asks once that has landed.
    expect(here).toMatch(/if \(guard\.on\) \{\s*returning = true;\s*window\.history\.forward\(\);\s*return;/);
    expect(here).toMatch(/if \(returning\) \{\s*returning = false;\s*if \(guard\.on\) guard\.ask\(\);\s*return;/);
    expect(here).toMatch(/onCancel=\{\(event\) => \{\s*event\.preventDefault\(\);\s*if \(guard\.on\) guard\.ask\(\);\s*else close\(\);/);
  });

  it('takes an answer no longer than the server does', () => {
    expect(swift).toContain(`static let longest = ${daily.MAX_ANSWER_LENGTH}`);
  });
});
