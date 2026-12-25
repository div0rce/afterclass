// What a page asks the iPhone app for, against a stand-in for the shell's bridge.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { push } from '@quad/core';
import { bleed, feel, inShell, notifyState, REMIND_AT_KEY, REMIND_KEY, REMINDER, remindAfter, remindOn, remindTime, turnRemindOff, turnRemindOn } from './native';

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
    expect(await turnRemindOn(new Date())).toBeNull();
    expect(remindOn()).toBe(false);
    expect(await remindAfter(new Date())).toBe(false);
  });
});

describe('inside the app', () => {
  it('asks iOS once, then holds one reminder a day after the game, saying only what is true', async () => {
    const seen = shell((m) => (m['do'] === 'notify.ask' ? 'on' : m['do'] === 'remind' ? true : null));
    const finished = new Date('2027-01-20T20:00:00Z');
    expect(await turnRemindOn(finished)).toBe('on');
    expect(remindOn()).toBe(true);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(seen).toEqual([{ do: 'notify.ask' }, { do: 'remind', at: push.sendAt(finished, zone).getTime(), ...REMINDER }]);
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

  it('a full-screen page asks for the whole screen and gives it back', async () => {
    const seen = shell(() => true);
    bleed(true);
    bleed(false);
    await Promise.resolve();
    expect(seen).toEqual([{ do: 'bleed', on: true }, { do: 'bleed', on: false }]);
  });

  it('a refusal turns nothing on and holds nothing', async () => {
    const seen = shell((m) => (m['do'] === 'notify.ask' ? 'off' : true));
    expect(await turnRemindOn(new Date())).toBe('off');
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
    expect(seen).toEqual([{ do: 'remind', at: null }]);
  });

  it('a shell that throws or answers nonsense never breaks the page', async () => {
    shell(() => {
      throw new Error('gone');
    });
    expect(await notifyState()).toBeNull();
    expect(await remindAfter(new Date())).toBe(false);
    shell(() => 'maybe');
    expect(await notifyState()).toBeNull();
  });
});

describe('when the reminder is due', () => {
  const finished = new Date('2027-01-20T20:00:00Z');
  it('follows the push rule: the next day, the time they played, never in the quiet hours', () => {
    expect(remindTime(finished, null, 'America/New_York')).toEqual(push.sendAt(finished, 'America/New_York'));
    const late = new Date('2027-01-21T07:30:00Z'); // 2:30 AM in New Brunswick
    expect(push.quiet(remindTime(late, null, 'America/New_York'), 'America/New_York')).toBe(false);
  });
  it('one already held for later stands; a past or broken one is replaced', () => {
    expect(remindTime(finished, '2027-01-21T19:30:00.000Z', 'UTC').toISOString()).toBe('2027-01-21T19:30:00.000Z');
    expect(remindTime(finished, '2027-01-19T19:30:00.000Z', 'UTC')).toEqual(push.sendAt(finished, 'UTC'));
    expect(remindTime(finished, 'soon', 'UTC')).toEqual(push.sendAt(finished, 'UTC'));
  });
});
