// Push rules (@quad/core `push`, docs/NOTIFICATIONS.md §14): which addresses the server will post to,
// which keys it will keep, and the words of the one push there is.
import { describe, expect, it } from 'vitest';
import { push } from '@quad/core';

const P256DH = `B${'A'.repeat(86)}`;
const AUTH = 'A'.repeat(22);

describe('the address a browser hands over', () => {
  it('takes the push services browsers use', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc:DEF_123-x',
      'https://web.push.apple.com/QGuO3bRYpYxGvT',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
      'https://wns2-by3p.notify.windows.com/w/?token=BQYAAA%3d',
    ]) expect(push.endpointProblem(ok), ok).toBeNull();
  });

  it('refuses anything that could point the server somewhere else', () => {
    for (const bad of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'https://user:pass@fcm.googleapis.com/x',
      'https://fcm.googleapis.com@evil.example/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/fcm.googleapis.com',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'https://FCM.googleapis.com/x',
      'https://fcm.googleapis.com',
      'https://fcm.googleapis.com/a b',
      'https://fcm.googleapis.com/a\\b',
      'https://push.apple.com/x',
      'javascript:alert(1)',
      '',
      `https://fcm.googleapis.com/${'a'.repeat(push.ENDPOINT_MAX)}`,
      42,
      null,
    ]) expect(push.endpointProblem(bad), String(bad)).not.toBeNull();
  });
});

describe('the keys a browser hands over', () => {
  it('takes an uncompressed P-256 point and a 16-byte secret', () => {
    expect(push.keysProblem(P256DH, AUTH)).toBeNull();
  });

  it('refuses the wrong size, the wrong alphabet and a compressed point', () => {
    expect(push.keysProblem(P256DH.slice(1), AUTH)).not.toBeNull();
    expect(push.keysProblem(`A${'A'.repeat(86)}`, AUTH)).not.toBeNull();
    expect(push.keysProblem(`B${'+'.repeat(86)}`, AUTH)).not.toBeNull();
    expect(push.keysProblem(P256DH, `${AUTH}A`)).not.toBeNull();
    expect(push.keysProblem(P256DH, undefined)).not.toBeNull();
    expect(push.keysProblem(undefined, AUTH)).not.toBeNull();
  });
});

describe('the push for a settled day', () => {
  it('says the day, the score and where it placed', () => {
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 412, topPercent: 8, campus: 'Rutgers' })).toEqual({ title: 'Jan 19: 412', body: 'Your score settled. Top 8% at Rutgers.', path: '/daily', tag: 'daily-settled' });
  });

  it('leaves the placing out when there is none to give', () => {
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 0, campus: 'Rutgers' }).body).toBe('Your score settled.');
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 5, topPercent: 50, campus: '' }).body).toBe('Your score settled.');
  });

  it("adds that today's is open only when it is still to play", () => {
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 412, topPercent: 8, campus: 'Rutgers', open: true }).body).toBe("Your score settled. Top 8% at Rutgers. Today's is open.");
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 412, campus: 'Rutgers', open: true }).body).toBe("Your score settled. Today's is open.");
    expect(push.settledMessage({ dayLabel: 'Jan 19', score: 412, topPercent: 8, campus: 'Rutgers', open: false }).body).not.toContain('open');
  });

  it('never reads the same two days running, and always says the same numbers', () => {
    const on = (variant: number, topPercent?: number) => push.settledMessage({ dayLabel: 'Jan 19', score: 412, topPercent, campus: 'Rutgers', open: true, variant });
    for (let day = -4; day < 12; day++) {
      expect(on(day).body).not.toBe(on(day + 1).body);
      expect(on(day, 8).body).not.toBe(on(day + 1, 8).body);
      expect(on(day, 8).title).toBe('Jan 19: 412');
      expect(on(day, 8).body).toContain('Top 8% at Rutgers');
      expect(on(day).body).toMatch(/^[A-Z].*Today's .*\.$/);
    }
    expect(on(3).body).toBe(on(0).body);
  });
});

describe('when it is sent', () => {
  const zone = 'America/New_York';
  const at = (finished: string): string => push.sendAt(new Date(finished), zone).toISOString();

  it('is the time of day they played, half an hour early', () => {
    expect(at('2027-01-19T15:00:00.000Z')).toBe('2027-01-20T14:30:00.000Z'); // 10:00 → 09:30
    expect(at('2027-01-20T02:00:00.000Z')).toBe('2027-01-21T01:30:00.000Z'); // 21:00 → 20:30
    expect(at('2027-01-19T05:20:00.000Z')).toBe('2027-01-20T04:50:00.000Z'); // 00:20 → 23:50
  });

  it('moves out of the quiet hours to the nearer edge', () => {
    expect(at('2027-01-19T06:30:00.000Z')).toBe('2027-01-20T05:50:00.000Z'); // 01:30 → 01:00 → 00:50
    expect(at('2027-01-19T06:29:00.000Z')).toBe('2027-01-20T05:59:00.000Z'); // 01:29 → 00:59, not quiet
    expect(at('2027-01-19T07:30:00.000Z')).toBe('2027-01-20T05:50:00.000Z'); // 02:30 → 02:00 → 00:50
    expect(at('2027-01-19T10:29:00.000Z')).toBe('2027-01-20T05:50:00.000Z'); // 05:29 → 04:59 → 00:50
    expect(at('2027-01-19T10:30:00.000Z')).toBe('2027-01-20T14:00:00.000Z'); // 05:30 → 05:00 → 09:00
    expect(at('2027-01-19T14:29:00.000Z')).toBe('2027-01-20T14:00:00.000Z'); // 09:29 → 08:59 → 09:00
    expect(at('2027-01-19T14:30:00.000Z')).toBe('2027-01-20T14:00:00.000Z'); // 09:30 → 09:00
  });

  it('knows the quiet hours by the campus clock', () => {
    const q = (iso: string): boolean => push.quiet(new Date(iso), zone);
    expect([q('2027-01-20T05:59:00.000Z'), q('2027-01-20T06:00:00.000Z'), q('2027-01-20T13:59:00.000Z'), q('2027-01-20T14:00:00.000Z')]).toEqual([false, true, true, false]);
  });

  it('goes by the campus clock, whatever the season', () => {
    expect(push.sendAt(new Date('2027-07-19T06:30:00.000Z'), zone).toISOString()).toBe('2027-07-20T04:50:00.000Z'); // 02:30 EDT → 00:50
    expect(push.sendAt(new Date('2027-07-19T06:30:00.000Z'), 'America/Los_Angeles').toISOString()).toBe('2027-07-20T06:00:00.000Z'); // 23:30 → 23:00
  });
});

describe('what the worker gets', () => {
  it('is sent as bounded JSON the worker can read', () => {
    const sent = JSON.parse(push.payloadOf({ title: 't'.repeat(500), body: 'b'.repeat(500), path: '/daily', tag: 'daily-settled' })) as Record<string, string>;
    expect(sent['title']).toHaveLength(80);
    expect(sent['body']).toHaveLength(200);
    expect(sent['path']).toBe('/daily');
    expect(sent['tag']).toBe('daily-settled');
  });

  it('asks in one line that says what it sends', () => {
    expect(push.ASK_LINE).toBe('Tell me when my score settles.');
    expect(push.ASK_DETAIL).toBe('One a day at most.');
  });
});
