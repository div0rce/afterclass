'use client';

// apps/web — the partners page and its printable media kit (docs/SPONSORS.md §8). The page is a
// picture of the deal: a shop in the game, the three things that happen, three prices and one way
// to reach us. Being in the game is free, and a shop's discount code in the game is a plan paid by
// the month or the year (§14). The longer lists (SHOP_OFFERS, what we accept) are on the media kit. The plan's price is read from Stripe through
// GET /api/v1/partners/plans, and no price is shown when none is set. What we accept is read from the
// same lists the API enforces. Every number comes from GET /api/v1/partners/kit, already under the
// small-number floor, so a precise small count never reaches this page (ADR-0015).
import './sponsor.css';
import './partners.css';
import type { ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { useApi } from './api';
import { ShopScene } from './shop-art';
import { Notice, Room, roomStyle } from './ui';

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

/** How a plan is paid and ended, said next to its price (ADR-0015). */
export const PLAN_FINE = 'Card on Stripe. Renews at this price until you cancel. Cancel any time from your own link.';

/** The shop drawn on the page: nobody's real shop. */
/** A made-up shop. Its logo is a made-up mark of ours, on the awning where a real shop's own goes. */
const SAMPLE_LOOK: platform.ShopLook = { kind: 'sandwich', color: '#ff7a1a', logo: '/sponsors/sample-shop.svg' };
const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const LINE = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** The three things that happen, drawn: a scan at the counter, the shop in the game, a code at the register. */
function Step({ n }: { readonly n: 1 | 2 | 3 }): ReactElement {
  const counter = (
    <>
      <rect x="0" y="156" width="240" height="44" fill={INK} />
      <rect x="0" y="148" width="240" height="12" fill={PAPER} {...LINE} />
    </>
  );
  return (
    <svg className="pt-step-art" viewBox="0 0 240 200" focusable="false" aria-hidden="true">
      {n === 1 ? (
        <>
          {counter}
          {/* The sticker on its stand. */}
          <g transform="rotate(-6 70 100)" {...LINE}>
            <rect x="28" y="52" width="84" height="96" rx="8" fill={PAPER} />
            <path d="M44 68h20v20h-20zM76 68h20v20h-20zM44 100h20v20h-20z" fill={INK} />
            <path d="M80 104h8M92 112h4M80 120h16M52 132h36" />
          </g>
          {/* A student's phone, reading it. */}
          <path d="M150 70L118 92M156 96L122 108" stroke={PAPER} strokeWidth="4" strokeLinecap="round" strokeDasharray="2 10" />
          <g transform="rotate(14 180 80)" {...LINE}>
            <rect x="146" y="18" width="68" height="124" rx="12" fill={INK} />
            <rect x="154" y="30" width="52" height="92" rx="4" fill="var(--room)" />
            <path d="M168 76l10 10l18 -22" fill="none" />
          </g>
        </>
      ) : n === 2 ? (
        <>
          {/* The game on a phone, with the shop in it. */}
          <rect x="62" y="6" width="124" height="188" rx="18" fill={INK} {...LINE} />
          <rect x="52" y="0" width="124" height="188" rx="18" fill={INK} {...LINE} />
          <rect x="62" y="14" width="104" height="160" rx="8" fill="var(--room)" />
          {[0, 1, 2, 3].map((i) => (
            <path key={i} d={`M${62 + i * 26} 44H${88 + i * 26}V70Q${75 + i * 26} 84 ${62 + i * 26} 70Z`} fill={i % 2 === 0 ? SAMPLE_LOOK.color : PAPER} {...LINE} />
          ))}
          <circle cx="114" cy="118" r="20" fill={PAPER} {...LINE} />
          <circle cx="107" cy="114" r="3" fill={INK} />
          <circle cx="121" cy="114" r="3" fill={INK} />
          <path d="M107 124Q114 131 121 124" fill="none" {...LINE} />
          <rect x="62" y="146" width="104" height="28" fill={INK} />
          <rect x="62" y="140" width="104" height="8" fill={PAPER} {...LINE} />
          {/* The item a student collected. */}
          <g transform="rotate(10 196 60)" {...LINE}>
            <rect x="170" y="34" width="52" height="52" rx="10" fill="#ffd84d" />
            <path d="M196 46l5 10l11 1l-8 8l2 11l-10 -5l-10 5l2 -11l-8 -8l11 -1z" fill={PAPER} />
          </g>
        </>
      ) : (
        <>
          {/* The keeper, and the code a student shows. */}
          <circle cx="70" cy="104" r="40" fill={PAPER} {...LINE} />
          <path d="M30 104V200H110V104" fill={SAMPLE_LOOK.color} {...LINE} />
          <circle cx="58" cy="98" r="9" fill="#fff" />
          <circle cx="84" cy="98" r="9" fill="#fff" />
          <circle cx="61" cy="99" r="4" fill={INK} />
          <circle cx="87" cy="99" r="4" fill={INK} />
          <path d="M60 120Q72 132 84 120" fill="none" {...LINE} />
          {counter}
          <g transform="rotate(-8 170 96)" {...LINE}>
            <path d="M118 60H222V84A12 12 0 0 0 222 108V132H118V108A12 12 0 0 0 118 84Z" fill="#ffd84d" />
            <path d="M150 116L190 76" />
            <circle cx="152" cy="80" r="8" fill={PAPER} />
            <circle cx="188" cy="112" r="8" fill={PAPER} />
          </g>
        </>
      )}
    </svg>
  );
}

const STEPS: ReadonlyArray<readonly [1 | 2 | 3, string]> = [
  [1, 'Students scan your sticker'],
  [2, 'Your shop is in their game'],
  [3, 'They show your code'],
];

/** The three prices, and nothing shown as a number unless Stripe gave it. */
export function Prices({ prices }: { readonly prices: platform.PlanPricesResponse | null | undefined }): ReactElement {
  const month = platform.planPriceText(prices?.month ?? null);
  const year = platform.planPriceText(prices?.year ?? null);
  return (
    <div className="pt-deal">
      <div className="pt-tile" data-tier="item">
        <p className="pt-tile-what">Sticker and your item</p>
        <p className="pt-tile-price">Free</p>
      </div>
      <div className="pt-tile" data-tier="code">
        <p className="pt-tile-what">Your discount code in the game</p>
        {prices === undefined ? (
          <p className="pt-tile-price">…</p>
        ) : !month && !year ? (
          <p className="pt-tile-price pt-tile-price--ask">Ask us</p>
        ) : (
          <p className="pt-tile-price">
            {month ? (
              <span>
                {month}
                <small> a month</small>
              </span>
            ) : null}
            {year ? (
              <span>
                {year}
                <small> a year</small>
              </span>
            ) : null}
          </p>
        )}
        {month || year ? <p className="pt-tile-fine">{PLAN_FINE}</p> : null}
      </div>
    </div>
  );
}

function LivePrices(): ReactElement {
  return <Prices prices={useApi<platform.PlanPricesResponse>('/api/v1/partners/plans').data} />;
}

/** The printable kit is linked once there are real numbers on it worth an owner's time. */
function KitLink(): ReactElement | null {
  const kit = useApi<platform.MediaKitResponse>('/api/v1/partners/kit').data;
  if (!kit || !('exact' in kit.players)) return null;
  return (
    <Link className="pt-kitlink" href="/partners/media-kit">
      Our numbers
    </Link>
  );
}

export function Partners(): ReactElement {
  return (
    <div className="ac-room pt" style={roomStyle('partners')}>
      <title>Partners · Afterclass</title>
      <header className="pt-stage">
        <ShopScene className="pt-shop" look={SAMPLE_LOOK} name="Your shop" sign fit="xMidYMid meet" height={376} />
        <h1 className="pt-say">Put your shop in the game</h1>
      </header>
      <ol className="pt-steps">
        {STEPS.map(([n, says]) => (
          <li key={n} className="pt-step">
            <Step n={n} />
            <p>{says}</p>
          </li>
        ))}
      </ol>
      <LivePrices />
      <a className="ac-btn ac-btn--wide pt-cta" href={MAILTO}>
        Email {PARTNER_CONTACT}
      </a>
      <Link className="pt-kitlink" href="/partners/deal">
        Find your deal
      </Link>
      <KitLink />
    </div>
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
