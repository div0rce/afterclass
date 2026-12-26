import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { Floors, Proofs } from './desk-sponsors';

const proof: platform.StaffProof = {
  month: '2027-02', sponsor: { id: 's1', name: 'Look Pizza' }, campus: 'ten', views: 90, clicks: 7, claimed: 2, redeemed: 1, visits: 3, repeats: 1, tapped: 2,
  setAside: [{ why: 'staff', n: 2 }, { why: 'farm', n: 4 }], says: 'Look Pizza, February 2027: 1 code was used at your counter.',
};

describe('what shops are told', () => {
  it('gives the words to send, and tells staff what was left out and why', () => {
    const html = renderToStaticMarkup(<Proofs proofs={[proof]} />);
    expect(html).toContain(proof.says);
    expect(html).toContain('2 of 3 visits were taps at the counter.');
    expect(html).toContain('Left out: staff accounts 2, accounts made only to scan 4.');
  });

  it('says so when nothing was left out, or nothing is written yet', () => {
    expect(renderToStaticMarkup(<Proofs proofs={[{ ...proof, visits: 0, setAside: [] }]} />)).toContain('Nothing left out.');
    expect(renderToStaticMarkup(<Proofs proofs={[]} />)).toContain('4 days after it ends');
  });
});

describe('the least a plan can cost', () => {
  const costs: platform.ShopCosts = { monthly: { server: 4_000, services: 2_000, tags: 3_000, help: 0, dues: 1_000 }, feeBps: 290, feeCents: 30, marginBps: 2_000 };
  const floor: platform.ShopFloorResponse = { costs, setAt: '2027-01-20T18:00:00.000Z', paying: 2, floors: [{ shops: 2, now: true, month: 6_211, year: 74_184 }], prices: [{ interval: 'month', cents: 4_900, covers: 3, under: true }] };

  it('says how many shops cover the costs, and when today’s price is under the floor', () => {
    const html = renderToStaticMarkup(<Floors floor={floor} />);
    expect(html).toContain('$49 a month covers the costs once 3 shops pay it. With the shops paying now, it is under the floor.');
    expect(html).toContain('2 (now)');
    expect(html).toContain('$62.11');
  });

  it('does not say under when it cannot know, or show a floor nobody gave costs for', () => {
    expect(renderToStaticMarkup(<Floors floor={{ ...floor, prices: [{ interval: 'month', cents: 4_900, covers: 1, under: null }] }} />)).toContain('covers the costs once 1 shop pays it.');
    expect(renderToStaticMarkup(<Floors floor={{ ...floor, prices: [{ interval: 'month', cents: 20, covers: null, under: null }] }} />)).toContain('never covers the costs');
    expect(renderToStaticMarkup(<Floors floor={{ costs: null, setAt: null, paying: 0, floors: [], prices: [] }} />)).toBe('<p class="ac-hint">Not known until every cost below is given.</p>');
  });
});
