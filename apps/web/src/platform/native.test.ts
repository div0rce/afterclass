// What a page asks the iPhone app for, against a stand-in for the shell's bridge.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { push } from '@quad/core';
import { PLAY_BEAT_MS, answerPresses, backInApp, bleed, feel, inPlay, inShell, notifyState, pressAnswers, REMIND_AT_KEY, REMIND_KEY, REMINDER, remindAfter, remindOn, remindTime, syncRemind, turnRemindOff, turnRemindOn } from './native';

type Message = Record<string, unknown>;
const stored = new Map<string, string>();
const page = (webkit?: unknown): void => {
  vi.stubGlobal('window', {
    webkit,
    addEventListener: () => undefined,
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) },
  });
};
function shell(answer: (m: Message) => unknown): Message[] {
  const seen: Message[] = [];
  page({ messageHandlers: { afterclass: { postMessage: async (m: Message) => (seen.push(m), answer(m)) } } });
  return seen;
}

beforeEach(() => page());
afterEach(() => {
  vi.unstubAllGlobals();
  stored.clear();
});

describe('outside the app', () => {
  it('every call does nothing and says so', async () => {
    expect(inShell()).toBe(false);
    expect(() => feel('tap')).not.toThrow();
    expect(await notifyState()).toBeNull();
    expect(await backInApp()).toBe(false);
    expect(await turnRemindOn({ at: new Date(), nextOpens: new Date() })).toBeNull();
    expect(remindOn()).toBe(false);
    expect(await remindAfter(new Date(), new Date())).toBe(false);
  });
});

describe('inside the app', () => {
  it('asks iOS once, then holds one reminder a day after the game, saying only what is true', async () => {
    const seen = shell((m) => (m['do'] === 'notify.ask' ? 'on' : m['do'] === 'remind' ? true : null));
    const finished = new Date('2027-01-20T20:00:00Z');
    const nextOpens = new Date('2027-01-21T05:00:00Z');
    expect(await turnRemindOn({ at: finished, nextOpens })).toBe('on');
    expect(remindOn()).toBe(true);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(seen).toEqual([{ do: 'notify.ask' }, { do: 'remind.keep', on: true }, { do: 'remind', at: push.sendAt(finished, zone).getTime(), ...REMINDER }]);
    expect(REMINDER).toEqual({ title: 'Afterclass', body: "Today's is open.", path: '/daily' });
  });

  it('with no shell a feel is a short buzz where the browser has one', () => {
    const buzzed: unknown[] = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { vibrate: (p: unknown) => (buzzed.push(p), true) });
    feel('win');
    expect(buzzed).toEqual([[12, 60, 24]]);
  });

  it('a result on the feed is felt through the app, once, and a press is left to the app', async () => {
    const seen = shell(() => true);
    const buzzed: unknown[] = [];
    vi.stubGlobal('navigator', { vibrate: (p: unknown) => (buzzed.push(p), true) });
    const { buzz } = await import('./feed-juice');
    buzz('right');
    buzz('wrong');
    buzz('tap');
    await Promise.resolve();
    expect(seen).toEqual([{ do: 'feel', kind: 'win' }, { do: 'feel', kind: 'fail' }]);
    expect(buzzed).toEqual([]);
  });

  it('a press answers on any key, but not on the feed while its Sound is off', () => {
    const on = (...found: string[]) => ({ closest: (selector: string) => (found.some((f) => selector.split(', ').includes(f)) ? ({} as Element) : null) });
    const key = 'button:not(:disabled)';
    expect(pressAnswers(on(key), true)).toBe(true);
    expect(pressAnswers(on(key), false)).toBe(true);
    expect(pressAnswers(on(key, '.fd-room'), true)).toBe(true);
    expect(pressAnswers(on(key, '.fd-room'), false)).toBe(false);
    expect(pressAnswers(on('.fd-room'), true)).toBe(false);
  });

  it('a key that puts itself out of use as it is pressed still gives its tap', async () => {
    const seen = shell(() => true);
    // A document with the browser's order: listeners on the way down, the key's own handler, listeners on the way up.
    type Hear = (event: { target: unknown }) => void;
    const down = new Set<Hear>();
    const up = new Set<Hear>();
    const doc = {
      addEventListener: (_: string, hear: Hear, capture?: boolean) => void (capture ? down : up).add(hear),
      removeEventListener: (_: string, hear: Hear, capture?: boolean) => void (capture ? down : up).delete(hear),
    };
    let disabled = false;
    const press = (): void => {
      const event = { target: { closest: (selector: string) => (selector.includes(':disabled') && !disabled ? {} : null) } };
      down.forEach((hear) => hear(event));
      disabled = true; // Place, Buying…
      up.forEach((hear) => hear(event));
    };
    const stop = answerPresses(doc as unknown as Document, () => true);
    press();
    await Promise.resolve();
    expect(seen).toEqual([{ do: 'feel', kind: 'tap' }]);
    press(); // out of use now: nothing to answer
    stop();
    disabled = false;
    press();
    await Promise.resolve();
    expect(seen).toHaveLength(1);
  });

  it('a full-screen page asks for the whole screen and gives it back', async () => {
    const seen = shell(() => true);
    bleed(true);
    bleed(false);
    await Promise.resolve();
    expect(seen).toEqual([{ do: 'bleed', on: true }, { do: 'bleed', on: false }]);
  });

  it('one full-screen part inside another does not give the screen back when it closes', async () => {
    const seen = shell(() => true);
    bleed(true); // first run
    bleed(true); // the character maker, over it
    bleed(false);
    await Promise.resolve();
    expect(seen).toEqual([{ do: 'bleed', on: true }]);
    bleed(false);
    await Promise.resolve();
    expect(seen.at(-1)).toEqual({ do: 'bleed', on: false });
  });

  it('back from sign-in is done by the app only when it says so', async () => {
    const seen = shell(() => true);
    expect(await backInApp()).toBe(true);
    expect(seen).toEqual([{ do: 'back' }]);
    shell(() => false);
    expect(await backInApp()).toBe(false);
    // A shell from before it knew the question refuses it.
    shell(() => {
      throw new Error('unknown');
    });
    expect(await backInApp()).toBe(false);
  });

  it('a refusal turns nothing on and holds nothing', async () => {
    const seen = shell((m) => (m['do'] === 'notify.ask' ? 'off' : true));
    expect(await turnRemindOn({ at: new Date(), nextOpens: new Date() })).toBe('off');
    expect(remindOn()).toBe(false);
    expect(seen).toEqual([{ do: 'notify.ask' }]);
  });

  it('off clears the reminder on the phone and here', async () => {
    const seen = shell(() => true);
    stored.set(REMIND_KEY, '1');
    stored.set(REMIND_AT_KEY, '2027-01-21T19:30:00.000Z');
    await turnRemindOff();
    expect(remindOn()).toBe(false);
    expect(stored.has(REMIND_AT_KEY)).toBe(false);
    expect(seen).toEqual([{ do: 'remind.keep', on: false }, { do: 'remind', at: null }]);
  });

  it('takes the switch over from the app, which draws the daily game itself', async () => {
    const at = Date.parse('2027-01-21T19:30:00.000Z');
    let kept: unknown = { on: true, at };
    const seen = shell(() => kept);
    await syncRemind();
    expect([stored.get(REMIND_KEY), stored.get(REMIND_AT_KEY)]).toEqual(['1', '2027-01-21T19:30:00.000Z']);
    kept = { on: false, at: null };
    await syncRemind();
    expect([...stored.keys()]).toEqual([]);
    expect(seen).toEqual([{ do: 'remind.state' }, { do: 'remind.state' }]);
  });

  it('tells an app that has never heard, and only when the reminder is on', async () => {
    const seen = shell(() => null);
    await syncRemind();
    stored.set(REMIND_KEY, '1');
    await syncRemind();
    expect(remindOn()).toBe(true);
    expect(seen).toEqual([{ do: 'remind.state' }, { do: 'remind.state' }, { do: 'remind.keep', on: true }]);
  });

  it('a shell that throws or answers nonsense never breaks the page', async () => {
    shell(() => {
      throw new Error('gone');
    });
    expect(await notifyState()).toBeNull();
    expect(await remindAfter(new Date(), new Date())).toBe(false);
    shell(() => 'maybe');
    expect(await notifyState()).toBeNull();
  });
});

describe('when the reminder is due', () => {
  const CAMPUS = 'America/New_York';
  const finished = new Date('2027-01-20T20:00:00Z');
  const opens = new Date('2027-01-21T05:00:00Z'); // midnight on campus
  it('follows the push rule: the next day, the time they played, never in the quiet hours', () => {
    expect(remindTime(finished, opens, null, CAMPUS)).toEqual(push.sendAt(finished, CAMPUS));
    const late = new Date('2027-01-21T07:30:00Z'); // 2:30 AM on campus
    expect(push.quiet(remindTime(late, new Date('2027-01-22T05:00:00Z'), null, CAMPUS), CAMPUS)).toBe(false);
  });
  it('never comes before the next game opens, however early in the day this one was finished', () => {
    const next = new Date('2027-01-22T05:00:00Z');
    const justAfterMidnight = new Date('2027-01-21T05:10:00Z');
    expect(push.sendAt(justAfterMidnight, CAMPUS).getTime()).toBeLessThan(next.getTime());
    expect(remindTime(justAfterMidnight, next, null, CAMPUS)).toEqual(next);
    // Midnight on campus is 6 AM in Paris, inside that phone's quiet hours.
    expect(remindTime(new Date('2027-01-21T05:10:00Z'), next, null, 'Europe/Paris').toISOString()).toBe('2027-01-22T08:00:00.000Z');
  });
  it('one already held for after the opening stands; a past, broken or too early one is replaced', () => {
    const due = push.sendAt(finished, CAMPUS);
    expect(remindTime(finished, opens, '2027-01-21T19:30:00.000Z', CAMPUS).toISOString()).toBe('2027-01-21T19:30:00.000Z');
    expect(remindTime(finished, opens, '2027-01-19T19:30:00.000Z', CAMPUS)).toEqual(due);
    expect(remindTime(finished, opens, 'soon', CAMPUS)).toEqual(due);
    // Yesterday's reminder, still to come this evening, would call a game open that is already played.
    expect(remindTime(finished, opens, '2027-01-21T02:30:00.000Z', CAMPUS)).toEqual(due);
  });
});

describe('a round in play (docs/IOS.md §1a)', () => {
  afterEach(() => {
    inPlay(false);
    vi.useRealTimers();
  });

  it('is said at once, then again every two seconds until it is over, and never after', async () => {
    vi.useFakeTimers();
    const seen = shell(() => null);
    inPlay(true);
    await vi.advanceTimersByTimeAsync(PLAY_BEAT_MS * 2 + 10);
    expect(seen).toEqual([
      { do: 'play', on: true },
      { do: 'play', on: true },
      { do: 'play', on: true },
    ]);
    inPlay(false);
    await vi.advanceTimersByTimeAsync(PLAY_BEAT_MS * 5);
    expect(seen).toHaveLength(4);
    expect(seen[3]).toEqual({ do: 'play', on: false });
  });

  it('said twice it still beats once, so the app is not told twice as often', async () => {
    vi.useFakeTimers();
    const seen = shell(() => null);
    inPlay(true);
    inPlay(true);
    await vi.advanceTimersByTimeAsync(PLAY_BEAT_MS + 10);
    expect(seen.filter((m) => m['on'] === true)).toHaveLength(3);
  });

  it('outside the app nothing is said and no clock is left running', async () => {
    vi.useFakeTimers();
    inPlay(true);
    expect(vi.getTimerCount()).toBe(0);
    inPlay(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
