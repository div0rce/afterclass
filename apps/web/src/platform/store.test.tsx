import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { platform } from '@quad/core';
import type { Player } from './player';

// The store page and the inbox, rendered from a stubbed API answer.
let data: unknown;
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/store' }));
vi.mock('./player', () => ({
  usePlayer: () => ({ player: { role: 'participant', tickets: 0, unread: 0, card: { handle: 'ana', displayName: 'Ana' } } as unknown as Player, refresh: () => Promise.resolve() }),
  PlayerProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock('./api', () => ({ useApi: () => ({ data, error: null, reload: () => undefined }), api: () => Promise.resolve({ ok: false }) }));

const { Offer, StorePage } = await import('./store');
const { default: NotificationsPage } = await import('@/app/(platform)/notifications/page');

const usd = (amountCents: number): platform.Money => ({ amountCents, currency: 'usd' });
const item = { id: 'frm_open_late', name: 'Open Late', rarity: 'rare', art: { type: 'frame' } } as unknown as platform.StoreItem;
const tier = { count: 50, tickets: 50, reached: false, claimed: false };
const store = (pending: boolean): platform.StoreResponse => ({
  season: {
    id: 's1', name: 'Winter', startsAt: '2026-12-21T00:00:00.000Z', endsAt: '2027-03-21T00:00:00.000Z', claimBy: '2027-03-28T00:00:00.000Z',
    points: 0, free: [tier], paid: [tier], pass: { price: usd(999), owned: false, pending },
  },
  starter: { price: usd(499), tickets: 500, item, shopPrice: 400, worth: 900, bought: false, pending },
  drops: [{ item: { ...item, id: 'bnr_first_edition', name: 'First Edition' }, price: usd(1499), left: 0, of: 100, owned: false, pending }],
});

beforeEach(() => {
  data = undefined;
});

describe('the store shelf', () => {
  it('offers to resume an open, unpaid checkout instead of hiding it as bought', () => {
    data = store(true);
    const html = renderToStaticMarkup(<StorePage />);
    expect(html.match(/Your checkout for this is open and not paid yet/g)).toHaveLength(3);
  });

  it('shows a plain buy offer when nothing is pending', () => {
    data = store(false);
    const html = renderToStaticMarkup(<StorePage />);
    expect(html).not.toContain('Your checkout for this is open');
    expect(html.match(/class="sto-offer-head"/g)).toHaveLength(3);
  });

  // The shelf renders with the 18+ box unticked, so its buttons all read "Tick 18 or older first":
  // the button's own label is checked on the offer with the box ticked.
  it('once 18+ is ticked, a pending offer’s button resumes its checkout instead of buying again', () => {
    const offer = (pending: boolean) => renderToStaticMarkup(<Offer title="Starter pack" price={usd(499)} adult product="starter" pending={pending}>{null}</Offer>);
    expect(offer(true)).toContain('>Resume checkout</button>');
    expect(offer(true)).not.toContain('Buy for');
    expect(offer(false)).toContain('Buy for');
    expect(offer(false)).not.toContain('Resume checkout');
  });
});

describe('store notifications', () => {
  const inbox = (type: string, payload: Record<string, string | number>) => ({
    unread: 0,
    items: [{ id: 'n1', type, data: payload, read: true, at: '2027-01-10T15:00:00.000Z', line: platform.inboxLine(type, payload) }],
  });

  it('a paid purchase names what was bought and links to the store', () => {
    data = inbox('catalogue.paid', { product: 'Starter pack', tickets: 500, item: 'Open Late' });
    const html = renderToStaticMarkup(<NotificationsPage />);
    expect(html).toContain('Payment received for Starter pack. You got Open Late (+500 tickets)');
    expect(html).toContain('href="/store"');
  });

  it('a revoked purchase gives the reason and the tickets removed, and links to the store', () => {
    data = inbox('catalogue.revoked', { reason: 'dispute', tickets: 300 });
    const html = renderToStaticMarkup(<NotificationsPage />);
    expect(html).toContain('A purchase was disputed, so what it gave was taken back (−300 tickets)');
    expect(html).toContain('href="/store"');
    data = inbox('catalogue.revoked', { reason: 'refund', tickets: 0, product: 'Starter pack' });
    expect(renderToStaticMarkup(<NotificationsPage />)).toContain('Your Starter pack was refunded, so what it gave was taken back</span>');
  });

  it('a sold-out or owned drop says so, not "tick 18 or older"', () => {
    const drop = (left: number, owned: boolean) => ({ item: { ...item, id: `bnr_${left}_${owned}`, name: 'First Edition' }, price: usd(1499), left, of: 100, owned, pending: false });
    data = { season: null, starter: null, drops: [drop(0, false), drop(5, true), drop(5, false)] } satisfies platform.StoreResponse;
    const html = renderToStaticMarkup(<StorePage />);
    expect(html).toContain('Sold out');
    expect(html).toContain('You have this one');
    expect(html.match(/Tick 18 or older first/g)).toHaveLength(1);
    expect(html).toContain('<b>0</b> of 100 left');
  });
});
