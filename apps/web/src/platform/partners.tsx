'use client';

// apps/web — the partners page and its printable media kit (docs/SPONSORS.md §8). What a shop is
// offered is read from SHOP_OFFERS: being in the game is free, and its discount code in the game is a
// plan paid by the month or the year (§14). The plan's price is read from Stripe through
// GET /api/v1/partners/plans, and no price is shown when none is set. What we accept is read from the
// same lists the API enforces. Every number comes from GET /api/v1/partners/kit, already under the
// small-number floor, so a precise small count never reaches this page (ADR-0015).
import './sponsor.css';
import './partners.css';
import type { ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { useApi } from './api';
import { SlotLineView } from './sponsor-line';
import { Notice, Room, Section } from './ui';

export const PARTNER_CONTACT = 'hello@afterclass.lol';
const MAILTO = `mailto:${PARTNER_CONTACT}?subject=${encodeURIComponent('My shop in Afterclass')}`;

/** A figure as the kit shows it: the count, or "under N" when it is below the floor. */
export const figureText = (f: platform.KitFigure): string => ('exact' in f ? f.exact.toLocaleString('en-US') : `under ${f.under}`);

const dateOf = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The media kit block: five real totals, and how to read them. */
export function KitFigures({ kit }: { readonly kit: platform.MediaKitResponse }): ReactElement {
  const rows: ReadonlyArray<readonly [string, platform.KitFigure, string]> = [
    ['Players', kit.players, 'accounts that have played at least once'],
    ['Weekly actives', kit.weeklyActives, 'played on at least one of the last 7 days'],
    ['Play days', kit.playDays, `one player playing one game on one day, last ${kit.windowDays} days`],
    ['Slot views', kit.slotViews, `sponsor and house lines shown, last ${kit.windowDays} days`],
    ['Slot clicks', kit.slotClicks, `sponsor and house lines followed, last ${kit.windowDays} days`],
  ];
  return (
    <div className="pt-kit">
      <dl className="pt-figures">
        {rows.map(([label, figure, means]) => (
          <div key={label} className="pt-figure">
            <dt>{label}</dt>
            <dd>
              <b>{figureText(figure)}</b>
              <span>{means}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="pt-fine">
        Counted on {dateOf(kit.asOf)} from our own records, every campus together. Load-test accounts are left out. Any figure under {kit.floor} is shown as
        &ldquo;under {kit.floor}&rdquo;, not as a number: small counts swing a lot and could point at people. A view is the line reaching a browser, not proof
        someone read it.
      </p>
    </div>
  );
}

function Kit(): ReactElement {
  const loaded = useApi<platform.MediaKitResponse>('/api/v1/partners/kit');
  if (loaded.data === undefined) return <p className="ac-dim">Counting…</p>;
  if (!loaded.data) return <Notice tone="bad">The numbers could not be loaded just now. Try again in a minute.</Notice>;
  return <KitFigures kit={loaded.data} />;
}

/** The plan's prices as a shop reads them. Nothing is shown as a number unless Stripe gave it. */
export function PlanPrices({ prices }: { readonly prices: platform.PlanPricesResponse | null | undefined }): ReactElement {
  const month = platform.planPriceText(prices?.month ?? null);
  const year = platform.planPriceText(prices?.year ?? null);
  if (prices === undefined) return <p className="pt-price pt-price--ask">…</p>;
  if (!month && !year) return <p className="pt-price pt-price--ask">Ask us for the price</p>;
  return (
    <div className="pt-prices">
      {month ? (
        <p className="pt-price">
          <b>{month}</b>
          <span>a month</span>
        </p>
      ) : null}
      {year ? (
        <p className="pt-price">
          <b>{year}</b>
          <span>a year</span>
        </p>
      ) : null}
    </div>
  );
}

export function Offers({ prices }: { readonly prices: platform.PlanPricesResponse | null | undefined }): ReactElement {
  const { item, code } = platform.SHOP_OFFERS;
  return (
    <div className="pt-tiers">
      <article className="ac-card pt-tier" data-tier="item">
        <h3>{item.name}</h3>
        <p className="pt-price">
          <b>{item.price}</b>
        </p>
        <ul>
          {item.includes.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </article>
      <article className="ac-card pt-tier" data-tier="code">
        <h3>{code.name}</h3>
        <PlanPrices prices={prices} />
        <ul>
          {code.includes.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </article>
    </div>
  );
}

function LiveOffers(): ReactElement {
  return <Offers prices={useApi<platform.PlanPricesResponse>('/api/v1/partners/plans').data} />;
}

/** How a plan is paid and ended, said next to its price. */
export const PLAN_FINE = 'Paid by card on Stripe. A plan renews at the price shown until you cancel. You cancel, pause or change your card from your own link, without writing to us.';

const SAMPLE: platform.SlotLine = { kind: 'sponsor', id: 'sample', sponsor: 'Your business', text: 'Your line, up to 140 characters.', href: '#how' };

export function Partners(): ReactElement {
  return (
    <Room room="partners" lede="Put your shop in the game students play. Being in it is free.">
      <div className="pt-stack">
        <Section title="What you get">
          <LiveOffers />
          <p className="pt-terms">{PLAN_FINE}</p>
        </Section>

        <Section title="Audience">
          <Kit />
          <p>
            <Link className="ac-btn ac-btn--small" href="/partners/media-kit">
              Printable media kit
            </Link>
          </p>
        </Section>

        <Section title="How your name looks">
          <div className="ac-card pt-how" id="how">
            <SlotLineView line={SAMPLE} />
            <ul>
              <li>
                Every sponsor line says <b>Sponsored</b> and <b>Presented by</b> your name, on its own dashed strip, never styled as part of a game.
              </li>
              <li>Your link goes through our click counter. Your site gets no referrer and we send you nothing about the player.</li>
              <li>Your logo is a file we host. No third-party script, pixel or image ever loads.</li>
              <li>Two of our staff approve each line before it runs. A sponsorship never changes a game&apos;s rules, prizes or rankings.</li>
            </ul>
          </div>
        </Section>

        <Section title="Who we accept">
          <div className="ac-card pt-rules">
            <div>
              <h3>Welcome</h3>
              <ul>
                {platform.SPONSOR_CATEGORIES.filter((c) => c.value !== 'other').map((c) => (
                  <li key={c.value}>{c.label}</li>
                ))}
              </ul>
            </div>
            <div className="pt-never">
              <h3>Never</h3>
              <ul>
                {Object.values(platform.BANNED_SPONSOR_CATEGORIES).map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <Section title="Talk to us">
          <div className="ac-card pt-contact">
            <p>Tell us your shop and where it is. We bring the sticker. If you want your code in the game too, we send a payment link.</p>
            <a className="ac-btn ac-btn--wide pt-cta" href={MAILTO}>
              Email {PARTNER_CONTACT}
            </a>
            <p className="ac-hint">
              Sponsored lines are covered by our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy</Link>.
            </p>
          </div>
        </Section>
      </div>
    </Room>
  );
}

/** One printable page: the two offers, the real numbers and the contact. The print stylesheet drops the site around it. */
export function MediaKit(): ReactElement {
  return (
    <Room room="partners" title="Media kit" lede="Afterclass for shops, on one page.">
      <p className="pt-crumbs pt-noprint">
        <Link href="/partners">Partners</Link>
      </p>
      <article className="pt-sheet" aria-label="Afterclass media kit">
        <header className="pt-sheet-head">
          <p className="pt-mark">AFTERCLASS</p>
          <p>Weekly games for college students. afterclass.lol</p>
        </header>
        <h2>Audience</h2>
        <Kit />
        <h2>Your shop in the game</h2>
        <LiveOffers />
        <p className="pt-fine">{PLAN_FINE}</p>
        <p className="pt-fine">
          Everything paid is labelled Sponsored with your name. No tracking, no third-party code, no player data shared. Not accepted:{' '}
          {Object.values(platform.BANNED_SPONSOR_CATEGORIES).join('; ').toLowerCase()}.
        </p>
        <p className="pt-sheet-contact">
          <b>{PARTNER_CONTACT}</b> · afterclass.lol/partners
        </p>
      </article>
      <p className="pt-noprint">
        <button type="button" className="ac-btn" onClick={() => window.print()}>
          Print
        </button>
      </p>
    </Room>
  );
}
