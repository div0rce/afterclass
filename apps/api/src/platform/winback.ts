// apps/api — save and win back (ADR-0039, docs/NOTIFICATIONS.md §15). A player whose Afterclass+ is set
// to end in days, whose membership ended two weeks ago, or who left a checkout unpaid gets one inbox line
// and one email about it: the true date, what they keep, Stripe's own price. At most one of any kind in
// 30 days, to players known to be 18 or older, in the daytime, never on a break. No discount and no
// countdown.
//
// Half of the players due one get nothing (W-01, docs/EXPERIMENTS.md). The judge reads what each half
// paid; from then on everyone gets the winning way, which may be no message at all.
import { listTenants, promoPushesAllowed } from '@quad/config';
import { platform as contracts } from '@quad/core';
import type { WinbackCandidate } from '@quad/db';
import type { MailMessage } from '../auth/mail.js';
import type { Platform } from './platform.js';
import { settled } from './judge.js';
import { moneyOpen } from './money-gates.js';
import { plusPrice } from './plus.js';
import { email, send } from './rivals.js';
import { storeView } from './store.js';

const DAY_MS = 86_400_000;
/** How often the pass looks. */
export const WINBACK_EVERY_MS = 10 * 60_000;
/** Players read at a time. */
const PAGE = 100;

export interface WinbackFacts {
  readonly kind: contracts.WinbackKind;
  /** Stripe's price as the player would be charged it, or null when Stripe did not say. */
  readonly price: string | null;
  /** "Monday, March 3", on the campus calendar. */
  readonly day: string | null;
  /** What was left in the store. */
  readonly name: string | null;
  /** The perks of a paid month, as `rewards.plus` has them. */
  readonly tickets: number;
  readonly item: string | null;
}

/** The words of one message. Every one of them is a fact from Stripe or our own records. */
export function winbackCopy(f: WinbackFacts): { subject: string; lead: string[]; button: string; path: string } {
  const month = `Each paid month brings ${f.tickets.toLocaleString('en-US')} tickets and the Plus badge on your profile.`;
  const terms = `${f.price ? `It is ${f.price} a month and` : 'It'} renews until you cancel, which takes one button on the same page.`;
  const kept = f.item ? `Your tickets and the ${f.item} frame are yours to keep.` : 'Your tickets are yours to keep.';
  if (f.kind === 'leaving') {
    return {
      subject: `Your Afterclass+ ends ${f.day ?? 'soon'}`,
      lead: [`You turned off renewal, so nothing more will be charged and Afterclass+ stops on ${f.day ?? 'the last day you paid for'}. ${kept}`, `Changed your mind? Turn it back on before then and nothing stops. ${month}`, terms],
      button: 'Keep Afterclass+', path: '/plus',
    };
  }
  if (f.kind === 'ended') {
    return {
      subject: 'Your Afterclass+ is off. Want it back?',
      lead: [`It ended on ${f.day ?? 'the last day you paid for'}, and nothing has been charged since. ${kept}`, month, terms],
      button: 'See Afterclass+', path: '/plus',
    };
  }
  if (f.kind === 'unpaid') {
    return {
      subject: 'You left Afterclass+ at the checkout',
      lead: ['The checkout closed before it was paid. Nothing was charged.', month, terms],
      button: 'See Afterclass+', path: '/plus',
    };
  }
  const name = f.name ?? 'something';
  return {
    subject: `You left ${name} at the checkout`,
    lead: ['The checkout closed before it was paid. Nothing was charged.', `It is still in the store${f.price ? ` for ${f.price}, one payment` : ''}.`],
    button: 'Open the store', path: '/store',
  };
}

/** The whole email, with its unsubscribe. */
export function winbackEmail(platform: Pick<Platform, 'siteUrl'>, secret: string, to: { userId: string; email: string }, facts: WinbackFacts): MailMessage {
  const words = winbackCopy(facts);
  return email(platform, secret, to, 'offer', {
    subject: words.subject,
    preheader: words.lead[0] ?? words.subject,
    heading: words.subject,
    lead: words.lead,
    reason: 'You got this because you had Afterclass+ or opened a checkout. One a month at most.',
    button: { label: words.button, href: new URL(words.path, platform.siteUrl).toString() },
  });
}

const priceText = (p: contracts.Money | null): string | null => (p ? contracts.formatPrice(p.amountCents, p.currency) : null);

/** What was left in the store, if this player can still buy it. Null: it is gone, so nothing is said about it. */
async function stillOnSale(platform: Platform, c: WinbackCandidate): Promise<{ name: string; price: string | null } | null> {
  const v = await storeView(platform, c.userId);
  if (c.product === 'starter') return v.starter?.price && !v.starter.bought ? { name: 'the starter pack', price: priceText(v.starter.price) } : null;
  if (v.season && c.product === `season:${v.season.id}`) return v.season.pass.price && !v.season.pass.owned ? { name: `the ${v.season.name} pass`, price: priceText(v.season.pass.price) } : null;
  const drop = v.drops.find((d) => c.product === `drop:${d.item.id}`);
  return drop && !drop.owned && drop.left > 0 ? { name: drop.item.name, price: priceText(drop.price) } : null;
}

/** One pass over everyone due. Safe on two servers at once: each message is taken in the database first. */
export async function runWinback(platform: Platform): Promise<void> {
  const { repo, rewards } = platform;
  if (rewards.winback.on === 0) return;
  const now = platform.now();
  const campuses = listTenants().filter((t) => promoPushesAllowed(t.id, now.getTime()) && contracts.winbackHour(now, t.timeZone ?? 'UTC'));
  if (campuses.length === 0) return;
  // Once W-01 is over and silence won, nobody is due anything.
  const winner = (await settled(platform)).winner('W-01');
  if (winner === 'held') return;
  const [plus, store] = await Promise.all([moneyOpen(platform, 'plus').then((open) => (open ? plusPrice(platform) : null)), moneyOpen(platform, 'store')]);
  const kinds = contracts.WINBACK_KINDS.filter((k) => (k === 'store_unpaid' ? store && platform.payments !== undefined : plus !== null));
  if (kinds.length === 0) return;
  const frame = await repo.economy.getItem(rewards.plus.itemId);
  const secret = platform.hashSecret;
  // Page by page, so players passed over (what they left is sold out) never hold up the ones behind them.
  const everyone = async function* (): AsyncGenerator<WinbackCandidate> {
    for (let after = ''; ; ) {
      const page = await repo.winback.due({ now, tenantIds: campuses.map((t) => t.id), kinds, after, limit: PAGE });
      yield* page;
      if (page.length < PAGE) return;
      after = page[page.length - 1]?.userId ?? '';
    }
  };
  for await (const c of everyone()) {
    const zone = campuses.find((t) => t.id === c.tenantId)?.timeZone ?? 'UTC';
    const sale = c.kind === 'store_unpaid' ? await stillOnSale(platform, c) : null;
    if (c.kind === 'store_unpaid' && !sale) continue;
    const own = c.kind === 'leaving' ? (c.amountCents !== null && c.currency ? { amountCents: c.amountCents, currency: c.currency } : null) : plus;
    const day = c.endsAt ? new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', month: 'long', day: 'numeric' }).format(c.endsAt) : null;
    const facts: WinbackFacts = {
      kind: c.kind, day, name: sale?.name ?? null, price: sale ? sale.price : priceText(own),
      tickets: rewards.plus.tickets, item: frame && frame.status !== 'removed' ? frame.name : null,
    };
    const arm = winner === 'sent' ? 'sent' : contracts.winbackArm(c.userId);
    const taken = await repo.winback.claim({ candidate: c, arm, at: now, inbox: { type: 'offer.back', data: { kind: c.kind, ...(day ? { day } : {}), ...(sale ? { name: sale.name } : {}) } } });
    // The inbox line is in; mail only with a signed unsubscribe link. No secret, no email.
    if (!taken || arm === 'held' || !secret) continue;
    await send(platform, winbackEmail(platform, secret, c, facts), () => repo.winback.emailed(c.kind, c.ref, platform.now()));
  }
}

/** The timed pass, at most once every WINBACK_EVERY_MS, and what is past its keep goes with it. */
export function createWinbackPass(platform: Platform): () => Promise<void> {
  let ranAt = 0;
  return async () => {
    const now = platform.now().getTime();
    if (now - ranAt < WINBACK_EVERY_MS) return;
    ranAt = now;
    await runWinback(platform);
    await platform.repo.winback.purge(new Date(now - contracts.WINBACK_KEEP_DAYS * DAY_MS));
  };
}
