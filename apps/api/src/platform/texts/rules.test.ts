// The plain rules behind text messages, one at a time. No database, no clock, no network.
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TextFacts } from '@quad/db';
import {
  DEFAULT_TEXTS_CONFIG, codeHash, composeText, decide, fitsOneSegment, gsmLength, inHoldout, keywordOf, loadTextsConfig, maskPhone, nextSendTime,
  normalizeUsPhone, overBudget, sameSitePath, signatureValid, toHash, whoOf, type DecisionInput, type TextsConfig,
} from './rules.js';
import { STARTED, STOPPED, TEXTS_ON, batteryFull, eventStarting, friendRequest, guildInvite, helpReply, rewardUnlocked, verificationCode, weeklyRelease } from './messages.js';

describe('US phone numbers', () => {
  it('reads every common spelling as E.164', () => {
    for (const raw of ['+12015550123', '2015550123', '(201) 555-0123', '201.555.0123', '201-555-0123', '1 201 555 0123', '+1 (201) 555-0123', '  2015550123  ']) {
      expect(normalizeUsPhone(raw), raw).toBe('+12015550123');
    }
  });

  it('refuses what is not a US number that could be a mobile', () => {
    const refused: unknown[] = [
      undefined, null, 2015550123, '', 'call me', '201555012', '20155501234', '+442079460000', '+2015550123', '12015550123x',
      '0015550123', // area codes start at 2
      '1015550123',
      '2010550123', // so do exchanges
      '2019110123', // N11 exchange
      '8005550123', // toll-free
      '9005550123', // premium
      '5552010123', // 555 is not a place
      '4165550123', // Canada
      '8765550123', // Jamaica
      '4415550123', // Bermuda
      `+1${'2'.repeat(40)}`,
    ];
    for (const raw of refused) expect(normalizeUsPhone(raw), String(raw)).toBeNull();
  });

  it('shows a player four numbers and keeps the rest out of every stand-in', () => {
    expect(maskPhone('0123')).toBe('•••• 0123');
    expect(toHash('+12015550123')).toMatch(/^[0-9a-f]{64}$/);
    expect(toHash('+12015550123')).not.toContain('2015550123');
    expect(toHash('+12015550123')).not.toBe(toHash('+12015550124'));
    expect(codeHash('u1', '123456')).not.toBe(codeHash('u2', '123456'));
    expect(codeHash('u1', '123456')).not.toContain('123456');
  });
});

describe('one segment', () => {
  it('counts the plain text alphabet, with a few characters costing two', () => {
    expect(gsmLength('Your Quad battery is full.')).toBe(26);
    expect(gsmLength('[ok]')).toBe(6);
    expect(gsmLength('party 🎉')).toBeNull();
    expect(gsmLength('curly ’ quote')).toBeNull();
    expect(fitsOneSegment('a'.repeat(160))).toBe(true);
    expect(fitsOneSegment('a'.repeat(161))).toBe(false);
    expect(fitsOneSegment(`${'a'.repeat(159)}[`)).toBe(false);
    expect(fitsOneSegment('')).toBe(false);
  });

  it('names who a batched text is from', () => {
    expect(whoOf(['ana'])).toBe('ana');
    expect(whoOf(['ana', 'ben'])).toBe('ana and 1 other');
    expect(whoOf(['ana', 'ben', 'cat'])).toBe('ana and 2 others');
    expect(composeText('{who} added you on Afterclass.', 'ana and 2 others', 'https://x.test/t/0123456789')).toBe('ana and 2 others added you on Afterclass. https://x.test/t/0123456789');
  });

  it('every text the service can write fits in one segment at its longest, link included', () => {
    const link = `${DEFAULT_TEXTS_CONFIG.linkBase}/t/0123456789`;
    const who = `${'h'.repeat(24)} and 99 others`;
    const drafts = [
      batteryFull(1), batteryFull(999), rewardUnlocked('R'.repeat(40)), rewardUnlocked('🎉'), eventStarting('E'.repeat(24), 'G'.repeat(16), 999, 'H'.repeat(48)),
      eventStarting('', '', 5, ''), friendRequest(), guildInvite('G'.repeat(31)), guildInvite('Ünïcödé 🎉'), weeklyRelease('G'.repeat(24), 'T'.repeat(60)),
    ];
    for (const draft of drafts) {
      const text = composeText(draft.body, who, link);
      expect(fitsOneSegment(text), `${draft.kind}: ${text.length}`).toBe(true);
      expect(draft.path.startsWith('/')).toBe(true);
    }
    for (const direct of [verificationCode('123456'), TEXTS_ON, STOPPED, STARTED, helpReply(undefined), helpReply('help@afterclass.example'), helpReply(`${'x'.repeat(80)}@afterclass.example`)]) {
      expect(fitsOneSegment(direct), direct).toBe(true);
    }
    expect(helpReply('help@afterclass.example')).toContain('help@afterclass.example');
    expect(helpReply('help@afterclass.example')).toMatch(/Msg & data rates may apply.*STOP/);
    // A name a text cannot carry is left out, not sent broken.
    expect(guildInvite('Ünïcödé 🎉').body).toBe('{who} invited you to a guild on Afterclass.');
  });

  it('a tracked link only ever stands for a path on our own site', () => {
    expect(sameSitePath('/canvas')).toBe('/canvas');
    expect(sameSitePath('/guilds/night-owls?tab=roster')).toBe('/guilds/night-owls?tab=roster');
    for (const bad of ['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'canvas', '', null, undefined, `/${'a'.repeat(200)}`]) {
      expect(sameSitePath(bad), String(bad)).toBeNull();
    }
  });
});

describe('allowed hours', () => {
  const hours = DEFAULT_TEXTS_CONFIG.hours;
  const next = (iso: string, zone = 'America/New_York'): string => nextSendTime(new Date(iso), zone, hours).toISOString();

  it('sends at once inside 10:00 to 19:00 local time', () => {
    expect(next('2026-12-02T20:00:00.000Z')).toBe('2026-12-02T20:00:00.000Z'); // Wednesday 15:00
    expect(next('2026-12-02T15:00:00.000Z')).toBe('2026-12-02T15:00:00.000Z'); // 10:00 exactly
    expect(next('2026-12-02T23:59:00.000Z')).toBe('2026-12-02T23:59:00.000Z'); // 18:59
  });

  it('holds an early or late text until the window opens', () => {
    expect(next('2026-12-02T12:10:00.000Z')).toBe('2026-12-02T15:00:00.000Z'); // 07:10 -> 10:00
    expect(next('2026-12-03T00:00:00.000Z')).toBe('2026-12-03T15:00:00.000Z'); // 19:00 Wednesday -> 10:00 Thursday
    expect(next('2026-12-03T04:30:00.000Z')).toBe('2026-12-03T15:00:00.000Z'); // 23:30 -> 10:00
  });

  it('never texts before noon on a Sunday', () => {
    expect(next('2026-12-06T15:30:00.000Z')).toBe('2026-12-06T17:00:00.000Z'); // Sunday 10:30 -> 12:00
    expect(next('2026-12-06T01:00:00.000Z')).toBe('2026-12-06T17:00:00.000Z'); // Saturday 20:00 -> Sunday 12:00
    expect(next('2026-12-06T17:00:00.000Z')).toBe('2026-12-06T17:00:00.000Z'); // Sunday noon is fine
  });

  it('follows the local clock through daylight saving and in another zone', () => {
    expect(next('2026-03-08T01:00:00.000Z')).toBe('2026-03-08T16:00:00.000Z'); // the Sunday clocks go forward: noon is 16:00 UTC
    expect(next('2026-03-09T03:00:00.000Z')).toBe('2026-03-09T14:00:00.000Z'); // Monday 10:00 is now 14:00 UTC
    expect(next('2026-12-02T16:00:00.000Z', 'America/Los_Angeles')).toBe('2026-12-02T18:00:00.000Z'); // 08:00 -> 10:00 Pacific
  });
});

describe('the holdout group', () => {
  it('is the same answer every time and close to the share asked for', () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => `user_${i}`);
    const held = ids.filter((id) => inHoldout(id, 'battery_full', 10));
    expect(held.length).toBeGreaterThan(850);
    expect(held.length).toBeLessThan(1150);
    expect(ids.filter((id) => inHoldout(id, 'battery_full', 10))).toEqual(held);
    // A different kind of text draws a different group.
    expect(ids.filter((id) => inHoldout(id, 'weekly_release', 10))).not.toEqual(held);
    expect(ids.some((id) => inHoldout(id, 'battery_full', 0))).toBe(false);
    expect(ids.every((id) => inHoldout(id, 'battery_full', 100))).toBe(true);
  });
});

describe('replies from a phone', () => {
  it('knows every way of saying stop, start and help', () => {
    for (const said of ['STOP', 'stop', ' Stop ', 'STOPALL', 'stop all', 'END', 'UNSUBSCRIBE', 'CANCEL', 'QUIT', 'REVOKE', 'OPT OUT', 'optout', 'opt-out', 'Stop.', 'stop texting me', 'STOP!!']) {
      expect(keywordOf(said), said).toBe('stop');
    }
    for (const said of ['START', 'start', 'UNSTOP', 'Start.']) expect(keywordOf(said), said).toBe('start');
    for (const said of ['HELP', 'help', 'INFO', 'Help!']) expect(keywordOf(said), said).toBe('help');
    for (const said of ['', 'hello', 'who is this', 'nonstop', 'please help me', 'stopping by later', 'starting now']) expect(keywordOf(said), said).toBeNull();
  });
});

describe('the webhook signature', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const now = new Date('2026-12-02T20:00:00.000Z');
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const rawBody = '{"data":{"id":"evt_1"}}';
  const signature = sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64');

  it('accepts the provider’s signature over the exact bytes', () => {
    expect(signatureValid({ publicKey: key, signature, timestamp, rawBody, now })).toBe(true);
  });

  it('refuses a changed body, a changed time, an old or future time, another key and anything missing', () => {
    expect(signatureValid({ publicKey: key, signature, timestamp, rawBody: `${rawBody} `, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp: String(Number(timestamp) + 1), rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp, rawBody, now: new Date(now.getTime() + 301_000) })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp, rawBody, now: new Date(now.getTime() - 301_000) })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp, rawBody, now: new Date(now.getTime() + 299_000) })).toBe(true);
    const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
    expect(signatureValid({ publicKey: other, signature, timestamp, rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: 'not a key', signature, timestamp, rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature: undefined, timestamp, rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp: undefined, rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature: 'AAAA', timestamp, rawBody, now })).toBe(false);
    expect(signatureValid({ publicKey: key, signature, timestamp: 'yesterday', rawBody, now })).toBe(false);
  });
});

describe('the budget', () => {
  const config: TextsConfig = { ...DEFAULT_TEXTS_CONFIG, costPerSegmentMicros: 10_000, dailyBudgetCents: 3, monthlyBudgetCents: 10 };

  it('stops at the daily or the monthly limit, counting texts already promised', () => {
    expect(overBudget({ dayMicros: 0, monthMicros: 0, queued: 0 }, 0, config)).toBe(false);
    expect(overBudget({ dayMicros: 20_000, monthMicros: 20_000, queued: 0 }, 0, config)).toBe(false); // the third cent
    expect(overBudget({ dayMicros: 30_000, monthMicros: 30_000, queued: 0 }, 0, config)).toBe(true);
    expect(overBudget({ dayMicros: 10_000, monthMicros: 10_000, queued: 2 }, 2, config)).toBe(true);
    expect(overBudget({ dayMicros: 0, monthMicros: 100_000, queued: 0 }, 0, config)).toBe(true);
    // The table in docs/NOTIFICATIONS.md: players x texts a month x $0.0098, plus $1.10 for the number.
    const monthly = (players: number, each: number): string => ((players * each * DEFAULT_TEXTS_CONFIG.costPerSegmentMicros) / 1_000_000 + 1.1).toFixed(2);
    expect([monthly(100, 2), monthly(100, 6), monthly(100, 15)]).toEqual(['3.06', '6.98', '15.80']);
    expect([monthly(1000, 2), monthly(1000, 6), monthly(1000, 15)]).toEqual(['20.70', '59.90', '148.10']);
    expect([monthly(5000, 2), monthly(5000, 6), monthly(5000, 15)]).toEqual(['99.10', '295.10', '736.10']);
    expect([monthly(20_000, 2), monthly(20_000, 6), monthly(20_000, 15)]).toEqual(['393.10', '1177.10', '2941.10']);
  });
});

describe('the decision, in its documented order', () => {
  const now = new Date('2026-12-02T20:00:00.000Z'); // Wednesday 15:00 in New York
  const config: TextsConfig = { ...DEFAULT_TEXTS_CONFIG, holdoutPercent: 100 };
  const input: DecisionInput = { userId: 'u1', category: 'game', kind: 'battery_full', now, unsendable: true, batched: false, timeZone: 'America/New_York', expiresAt: new Date(now.getTime() - 1) };
  // Everything that can say no, saying no at once.
  const worst: TextFacts = {
    tenantId: 'ten_rutgers', phone: false, stopped: true, on: false, duplicate: true, seenAt: now, playedAt: null, lastOfKindAt: new Date(now.getTime() - 3_600_000),
    dayCategory: 5, day: 5, week: 50, spend: { dayMicros: 10 ** 9, monthMicros: 10 ** 9, queued: 0 },
  };

  it('answers with the first rule that says no, and only then the next', () => {
    const reasons: Array<string | undefined> = [];
    let facts = worst;
    let ask = input;
    const step = (change: () => void): void => {
      reasons.push(decide(facts, ask, config).reason);
      change();
    };
    step(() => (ask = { ...ask, unsendable: false }));
    step(() => (facts = { ...facts, phone: true }));
    step(() => (facts = { ...facts, stopped: false }));
    step(() => (facts = { ...facts, on: true }));
    step(() => (facts = { ...facts, duplicate: false }));
    step(() => (facts = { ...facts, seenAt: new Date(now.getTime() - 3_600_000) })); // away for an hour: no longer active
    step(() => (facts = { ...facts, playedAt: new Date(now.getTime() - 1_800_000) })); // played since the last reminder
    step(() => (facts = { ...facts, dayCategory: 0 }));
    step(() => (facts = { ...facts, day: 1 }));
    step(() => (facts = { ...facts, week: 5 }));
    step(() => (facts = { ...facts, spend: { dayMicros: 0, monthMicros: 0, queued: 0 } }));
    step(() => (ask = { ...ask, expiresAt: new Date(now.getTime() + 60_000) }));
    step(() => undefined);
    expect(reasons).toEqual([
      'too_long', 'no_phone', 'stopped', 'category_off', 'duplicate', 'active', 'reminder_repeat', 'cap_category', 'cap_day', 'cap_week', 'budget', 'quiet_hours', 'holdout',
    ]);
    expect(decide(facts, ask, { ...config, holdoutPercent: 0 })).toEqual({ status: 'queued', keyed: true, dueAt: now });
  });

  it('only records the dedupe key once a request was eligible, so a refused one can be asked again', () => {
    expect(decide(worst, { ...input, unsendable: false }, config).keyed).toBe(false);
    expect(decide({ ...worst, phone: true, stopped: false, on: true }, { ...input, unsendable: false }, config)).toMatchObject({ reason: 'duplicate', keyed: true });
  });

  it('applies the in-a-game and one-reminder rules to game reminders only', () => {
    const facts: TextFacts = { ...worst, phone: true, stopped: false, on: true, duplicate: false, dayCategory: 0, day: 0, week: 0, spend: { dayMicros: 0, monthMicros: 0, queued: 0 } };
    const open = { ...input, unsendable: false, expiresAt: new Date(now.getTime() + 60_000) };
    const none = { ...config, holdoutPercent: 0 };
    expect(decide(facts, open, none).reason).toBe('active');
    expect(decide(facts, { ...open, category: 'social', kind: 'friend_request' }, none).status).toBe('queued');
    // The game can answer "are they playing" itself.
    expect(decide(facts, { ...open, active: false }, none).reason).toBe('reminder_repeat');
    expect(decide({ ...facts, seenAt: null, lastOfKindAt: null }, { ...open, active: true }, none).reason).toBe('active');
  });

  it('holds a text for the window, waits a quarter hour for a batch, and expires what cannot go in time', () => {
    const facts: TextFacts = { ...worst, phone: true, stopped: false, on: true, duplicate: false, seenAt: null, lastOfKindAt: null, dayCategory: 0, day: 0, week: 0, spend: { dayMicros: 0, monthMicros: 0, queued: 0 } };
    const none = { ...config, holdoutPercent: 0 };
    const late = new Date('2026-12-03T02:00:00.000Z'); // 21:00
    const ask: DecisionInput = { userId: 'u1', category: 'event', kind: 'event_starting', now: late, unsendable: false, batched: false, timeZone: 'America/New_York' };
    expect(decide(facts, ask, none)).toEqual({ status: 'queued', keyed: true, dueAt: new Date('2026-12-03T15:00:00.000Z') });
    expect(decide(facts, { ...ask, expiresAt: new Date('2026-12-03T03:00:00.000Z') }, none)).toEqual({ status: 'expired', reason: 'quiet_hours', keyed: true });
    expect(decide(facts, { ...ask, now, batched: true }, none).dueAt).toEqual(new Date(now.getTime() + 15 * 60_000));
    // A held-out text records when it would have gone, which is what it is judged from.
    expect(decide(facts, { ...ask, now }, config)).toEqual({ status: 'suppressed', reason: 'holdout', keyed: true, dueAt: now });
  });
});

describe('configuration', () => {
  it('uses the documented defaults when nothing is set', () => {
    expect(loadTextsConfig({}, 'https://afterclass.localhost')).toEqual(DEFAULT_TEXTS_CONFIG);
    expect(DEFAULT_TEXTS_CONFIG).toMatchObject({ costPerSegmentMicros: 9800, dailyBudgetCents: 300, monthlyBudgetCents: 4000, verifyDailyCap: 200, holdoutPercent: 10 });
  });

  it('reads every key, and keeps the safe default (with a warning) for a value that makes no sense', () => {
    const warnings: string[] = [];
    const config = loadTextsConfig(
      {
        TEXTS_COST_PER_SEGMENT_MICROS: '8300', TEXTS_DAILY_BUDGET_CENTS: '500', TEXTS_MONTHLY_BUDGET_CENTS: 'lots', TEXTS_VERIFY_DAILY_CAP: '50', TEXTS_HOLDOUT_PERCENT: '20',
        TEXTS_CAP_PER_DAY: '3', TEXTS_SEND_FROM_HOUR: '20', TEXTS_RETRY_MINUTES: '2, 10', TEXTS_TIME_ZONE: 'Mars/Olympus', AFTERCLASS_SUPPORT_EMAIL: 'help@afterclass.example',
        TELNYX_PUBLIC_KEY: 'a2V5',
      },
      'https://afterclass.example',
      (m) => warnings.push(m),
    );
    expect(config).toMatchObject({
      costPerSegmentMicros: 8300, dailyBudgetCents: 500, monthlyBudgetCents: 4000, verifyDailyCap: 50, holdoutPercent: 20, caps: { categoryPerDay: 1, perDay: 3, perWeek: 6 },
      hours: DEFAULT_TEXTS_CONFIG.hours, retryMinutes: [2, 10], timeZone: 'America/New_York', linkBase: 'https://afterclass.example', supportEmail: 'help@afterclass.example',
      webhookPublicKey: 'a2V5',
    });
    expect(warnings.join('\n')).toMatch(/TEXTS_MONTHLY_BUDGET_CENTS/);
    expect(warnings.join('\n')).toMatch(/TEXTS_TIME_ZONE/);
    expect(warnings.join('\n')).toMatch(/TEXTS_SEND_FROM_HOUR/);
    expect(warnings).toHaveLength(3);
  });
});
