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
