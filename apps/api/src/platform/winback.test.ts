// The rules and words of save and win back (ADR-0039). The pass is in platform-winback.integration.test.ts.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { winbackCopy, winbackEmail, type WinbackFacts } from './winback.js';

const facts = (over: Partial<WinbackFacts> = {}): WinbackFacts => ({ kind: 'leaving', price: '$4.99', day: 'Wednesday, March 3', name: null, tickets: 500, item: 'Plus', ...over });
const ids = Array.from({ length: 4000 }, (_, i) => `cmuser${i.toString(36)}x${i}`);

describe('the halves', () => {
  it('are even, fixed, and tell nothing about any other experiment\'s halves', () => {
    const sent = ids.filter((id) => platform.winbackArm(id) === 'sent');
    expect(sent.length / ids.length).toBeCloseTo(0.5, 1);
    for (const other of [(id: string) => platform.brainArm(id) === 'brain', (id: string) => platform.offerArm(id) === 'bandit']) {
      expect(sent.filter(other).length / sent.length).toBeCloseTo(0.5, 1);
    }
  });
});

describe('the hours', () => {
  it.each([['2027-04-19T14:59:00Z', false], ['2027-04-19T15:00:00Z', true], ['2027-04-19T23:59:00Z', true], ['2027-04-20T00:00:00Z', false], ['2027-01-19T15:59:00Z', false], ['2027-01-19T16:00:00Z', true]])('%s: %s in New Brunswick', (iso, ok) => {
    expect(platform.winbackHour(new Date(iso), 'America/New_York')).toBe(ok);
  });
});

describe('the words', () => {
  it('say in every kind what is true, with the price, that it renews and that cancelling is easy', () => {
    for (const kind of ['leaving', 'ended', 'unpaid'] as const) {
      const all = winbackCopy(facts({ kind })).lead.join(' ');
      expect(all).toContain('$4.99 a month and renews until you cancel');
      expect(all).toMatch(/nothing (more will be|has been) charged|Nothing was charged/);
    }
    expect(winbackCopy(facts({ kind: 'store_unpaid', name: 'the starter pack', price: '$2.99' })).lead.join(' ')).toContain('for $2.99, one payment');
  });

  it('never press: no countdown, discount, stock or loss talk', () => {
    for (const kind of platform.WINBACK_KINDS) {
      const c = winbackCopy(facts({ kind, name: 'the starter pack' }));
      expect([c.subject, ...c.lead].join(' ')).not.toMatch(/hurry|last chance|only \d|left in stock|\bdeal\b|% off|discount|expires|don.t miss|\blose\b/i);
    }
  });

  it('leave out what is not known instead of making it up', () => {
    for (const kind of platform.WINBACK_KINDS) {
      const c = winbackCopy(facts({ kind, price: null, day: null, item: null }));
      expect([c.subject, ...c.lead].join(' ')).not.toMatch(/null|undefined|\$/);
    }
  });

  it('come with their own unsubscribe', () => {
    const mail = winbackEmail({ siteUrl: 'https://example.test' }, 'k', { userId: 'u1', email: 'u1@example.edu' }, facts());
    expect(mail.headers?.['List-Unsubscribe']).toContain('/api/v1/email/unsubscribe?token=u1.offer.');
  });
});
