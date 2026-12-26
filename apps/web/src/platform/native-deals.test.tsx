// A shop's deal in the iPhone app is the site's (docs/IOS.md §1a, docs/SPONSORS.md §9.1): what every screen of it
// says, how long it waits, and the shop's own front. The answers and the drawing are written from here, and CI
// works each one out in Swift and compares (apps/ios/Checks/DealChecks.swift). After changing the words, the
// times or the art, run `npx vitest run src/platform/native-deals.test.tsx -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { flatten, type Outline } from './flat-art';
import { ShopScene, signLines } from './shop-art';
import { ASKS, CHECK_MS, DealAsk, DealElsewhere, DealLive, DealLost, LOST_MS, clockLeft, dealKey, dealLine } from './shop-deal';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const HANDLE = 'night_owl';
const LEFT = 29 * 60_000 + 4_200;

const deal = (changes: Partial<platform.PlayerCoupon>): platform.PlayerCoupon => ({
  id: 'deal_1', sponsor: 'Look Burgers', offer: '20% off', minCents: 1800, look: { kind: 'burger', color: '#e5484d', logo: null },
  every: 'week', state: 'ready', claimedAt: '2027-01-05T17:00:00.000Z', redeemBy: '2027-01-30T17:00:00.000Z', activeMs: 0, againOn: null, ...changes,
});
const CASES: ReadonlyArray<readonly [string, platform.PlayerCoupon]> = [
  ...platform.MEMBER_DEAL_EVERY.map((every) => [`good ${every}`, deal({ every })] as const),
  ['that is running', deal({ state: 'active', activeMs: LEFT })],
  ['used until a new week', deal({ state: 'used', againOn: '2027-01-11' })],
  ['used until a new year', deal({ state: 'used', againOn: '2027-01-01' })],
  ['used for good', deal({ state: 'used', every: 'once' })],
  ['that is over', deal({ state: 'over' })],
  ['with cents in its minimum', deal({ minCents: 1250 })],
  ['with a few cents in it', deal({ minCents: 1005 })],
  ['with no minimum', deal({ minCents: null })],
  ['with a long offer', deal({ offer: 'Free topping on any large drink' })],
  ['just short of long', deal({ offer: 'x'.repeat(28) })],
];

/** The lines a screen prints, without the shop's drawing. */
function lines(screen: ReactElement): readonly string[] {
  return renderToStaticMarkup(screen).replace(/<svg[\s\S]*?<\/svg>/g, '').split(/<[^>]*>/).filter((line) => line !== '');
}
const nothing = (): void => undefined;
const said = (coupon: platform.PlayerCoupon): Readonly<Record<string, readonly string[]>> => ({
  ask: lines(<DealAsk coupon={coupon} busy={false} note="" go={nothing} close={nothing} />),
  live: lines(<DealLive coupon={coupon} name={`@${HANDLE}`} left={LEFT} close={nothing} />),
  lost: lines(<DealLost close={nothing} />),
  elsewhere: lines(<DealElsewhere busy={false} note="" take={nothing} close={nothing} />),
});

describe('a shop\'s deal in the iPhone app', () => {
  it('gives CI the site\'s words, clock and waits', async () => {
    const page = read('./sponsor-line.tsx');
    const heading = /<h2 className="ac-small">([^<]+)<\/h2>/.exec(page)?.[1];
    expect(heading).toBe('Your deals');
    const site = {
      heading,
      handle: HANDLE,
      left: LEFT,
      times: { checkMs: CHECK_MS, lostMs: LOST_MS, asks: ASKS, minutes: platform.DEAL_ACTIVE_MINUTES },
      cases: CASES.map(([name, coupon]) => ({
        name, deal: coupon, text: platform.dealText(coupon.offer, coupon.minCents), line: dealLine(coupon), key: dealKey(coupon.state),
        long: renderToStaticMarkup(<DealLive coupon={coupon} name="" left={0} close={nothing} />).includes('data-long="true"'), said: said(coupon),
      })),
      clocks: [-5, 0, 1, 999, 1000, 1001, 59_000, 59_001, 60_000, 545_000, 1_799_999, 1_800_000].map((ms) => ({ ms, says: clockLeft(ms) })),
      signs: ['Look Boba', 'Fourteen chars', 'Fifteen charact', 'Averyverylongname', 'The Corner Slice House', '  Two   spaces  in it now ', 'A Bakery On The Avenue'].map((name) => ({ name, lines: signLines(name) })),
      kinds: platform.SHOP_ART_KINDS,
    };
    await expect(`${JSON.stringify(site, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/deals.json');
  });

  it('draws every shop from the site\'s own art', async () => {
    const OURS = '#123456';
    const height = 376;
    const draw = (kind: platform.ShopArtKind, logo: string | null = null): readonly Outline[] =>
      flatten(renderToStaticMarkup(<ShopScene look={{ kind, color: OURS, logo }} name="X" sign height={height} />), { [OURS]: 'shop' });
    const all = platform.SHOP_ART_KINDS.map((kind) => draw(kind));
    const same = (at: (list: readonly Outline[]) => Outline | undefined): boolean => new Set(all.map((list) => JSON.stringify(at(list)))).size === 1;
    // Everything but the food is the same front for every shop.
    let head = 0;
    while (same((list) => list[head])) head += 1;
    let tail = 0;
    while (same((list) => list[list.length - 1 - tail])) tail += 1;
    const first = all[0]!;
    expect(head).toBeGreaterThan(8);
    expect(tail).toBeGreaterThan(8);

    const withLogo = renderToStaticMarkup(<ShopScene look={{ kind: 'shop', color: OURS, logo: '/sponsors/sample-shop.svg' }} name="X" sign height={height} />);
    const plain = new Set(draw('shop').map((o) => JSON.stringify(o)));
    const patch = flatten(withLogo, { [OURS]: 'shop' }).filter((o) => !plain.has(JSON.stringify(o)));
    expect(patch).toHaveLength(1);
    const image = /<image [^>]*>/.exec(withLogo)![0];

    const art = {
      width: 400,
      height,
      patch: patch[0],
      logo: ['x', 'y', 'width', 'height'].map((name) => Number(new RegExp(` ${name}="([^"]+)"`).exec(image)![1])),
      behind: first.slice(0, head),
      front: first.slice(first.length - tail),
      food: Object.fromEntries(platform.SHOP_ART_KINDS.map((kind, i) => [kind, all[i]!.slice(head, all[i]!.length - tail)])),
    };
    // One outline to a line, so a change to the art can be read.
    const text = JSON.stringify(art, null, 1).replace(/\{\s+"d"[^}]*\}/g, (outline) => JSON.stringify(JSON.parse(outline)));
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(art)));
    await expect(`${text}\n`).toMatchFileSnapshot('../../../ios/Afterclass/ShopScene.json');
  });

  it('asks the server the same things, and has no words of its own', () => {
    const swift = read('../../../ios/Afterclass/Deals.swift');
    const site = read('./shop-deal.tsx');
    for (const path of ['/api/v1/coupons', '/activate', '/screen?screen=']) {
      expect(site, path).toContain(path);
      expect(swift, path).toContain(path);
    }
    // Every line comes from Rules/Deal.swift, which the checks hold to the site.
    expect(swift.match(/(?:Text|Button)\("(?!@\\\(handle\)")[^"]*[A-Za-z]{2}[^"]*"/g)).toBeNull();
    expect(swift).toContain('Text(Deal.heading)');
    const you = read('../../../ios/Afterclass/You.swift');
    expect(you).not.toMatch(/redeemedAt|coupon\.code|coupon codes/);
  });
});
