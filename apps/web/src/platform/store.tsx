'use client';

// apps/web — the store (docs/PAYMENTS.md §11): the season's tracks, the season pass, the starter pack
// and limited drops. Every price came from Stripe and every count and stock from Postgres, through the
// API: nothing on this page is typed in. What a purchase holds, what it costs and that it is one payment
// with no renewal sit next to each button, before anyone pays (ADR-0015). Paying happens on Stripe's page.
import './store.css';
import { useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import { Gate, Notice, Room, Section, Tickets } from './ui';

type Store = platform.StoreResponse;
type SeasonView = platform.SeasonView;

const dateOf = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const money = (m: platform.Money): string => platform.formatPrice(m.amountCents, m.currency);
const n = (v: number): string => v.toLocaleString('en-US');

/** What one tier gives: tickets, an item, or both. */
function Reward({ tier }: { readonly tier: platform.SeasonTierView }): ReactElement {
  return (
    <span className="sto-reward">
      {tier.tickets > 0 ? <Tickets amount={tier.tickets} sign /> : null}
      {tier.item ? (
        <span className="sto-reward-item" title={tier.item.description}>
          {/* A title is its own words: the name says it, and a thumbnail would only crop it. */}
          {tier.item.art.type === 'title' ? null : (
            <span className="sto-thumb">
              <ItemArt art={tier.item.art} label={tier.item.name} />
            </span>
          )}
          {tier.item.art.type === 'title' ? `“${tier.item.name}” title` : tier.item.name}
        </span>
      ) : null}
    </span>
  );
}

function Mark({ tier, locked }: { readonly tier: platform.SeasonTierView; readonly locked?: boolean }): ReactElement {
  if (locked) return <Sprite name="lock" size={14} />;
  if (tier.claimed) return <Sprite name="check" size={14} />;
  return tier.reached ? <span className="sto-dot sto-dot--ready" /> : <span className="sto-dot" />;
}

function Season({ season, reload }: { readonly season: SeasonView; readonly reload: () => void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const next = platform.nextTier(season.points, season.free);
  const prev = season.free.filter((t) => season.points >= t.count).at(-1)?.count ?? 0;
  const ready = [...season.free, ...(season.pass.owned ? (season.paid ?? []) : [])].some((t) => t.reached && !t.claimed);
  const [now] = useState(() => Date.now());
  const ended = Date.parse(season.endsAt) <= now;
  const started = Date.parse(season.startsAt) <= now;
  return (
    <section className="ac-card sto-season">
      <div className="sto-season-head">
        <h2 className="sto-h">{season.name}</h2>
        <p className="ac-dim">
          {!started ? `Starts ${dateOf(season.startsAt)}. ` : null}
          {ended ? `Ended ${dateOf(season.endsAt)}. Claim what you reached by ${dateOf(season.claimBy)}.` : `Ends ${dateOf(season.endsAt)}.`}
        </p>
      </div>
      <div className="sto-points">
        <b>{n(season.points)}</b>
        <span>season points</span>
      </div>
      {next ? (
        <>
          <progress className="ac-meter" max={next.count - prev} value={season.points - prev} aria-label={`Progress to ${next.count} points`} />
          <p className="ac-small ac-dim">
            {n(next.count - season.points)} more to the next tier. Every point a game counts for you from start to end counts here: on Quad, one pixel is one point.
          </p>
        </>
      ) : (
        <p className="ac-small">Every tier reached. Nicely done.</p>
      )}
      <ol className={season.paid ? 'sto-ladder' : 'sto-ladder sto-ladder--free'}>
        <li className="sto-ladder-head" aria-hidden="true">
          <span>Points</span>
          <span>Free</span>
          {season.paid ? <span>Pass</span> : null}
        </li>
        {season.free.map((tier, i) => {
          const paid = season.paid?.[i];
          return (
            <li key={tier.count} className={tier.reached ? 'sto-tier sto-tier--reached' : 'sto-tier'}>
              <span className="sto-count">{n(tier.count)}</span>
              <span className="sto-cell">
                <Mark tier={tier} />
                <Reward tier={tier} />
              </span>
              {paid ? (
                <span className="sto-cell sto-cell--paid">
                  <Mark tier={paid} locked={!season.pass.owned} />
                  <Reward tier={paid} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {ready ? (
        <button
          type="button"
          className="ac-btn ac-btn--wide"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const res = await api<platform.SeasonClaimResponse>('POST', '/api/v1/store/claim', {});
            setBusy(false);
            if (res.ok && res.data) {
              const got = [res.data.tickets > 0 ? `${n(res.data.tickets)} tickets` : '', ...res.data.items].filter(Boolean).join(' and ');
              setNote({ tone: 'good', text: got ? `Claimed ${got}.` : 'Nothing new to claim.' });
              reload();
            } else setNote({ tone: 'bad', text: res.message });
          }}
        >
          {busy ? 'Claiming…' : 'Claim your rewards'}
        </button>
      ) : null}
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
      {season.pass.owned ? <p className="ac-small">You have the pass: the second track is yours to claim.</p> : null}
    </section>
  );
}

/** One thing for sale: what it is, what it costs, and the button. */
export function Offer({
  title,
  price,
  adult,
  product,
  itemId,
  children,
  label,
  pending = false,
}: {
  readonly title: string;
  readonly price: platform.Money;
  readonly adult: boolean;
  readonly product: platform.StoreProduct;
  readonly itemId?: string;
  readonly children: ReactNode;
  readonly label?: string | undefined;
  /** A checkout of theirs for this is open and unpaid: the button takes them back to it. */
  readonly pending?: boolean;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="ac-card sto-offer">
      <div className="sto-offer-head">
        <h3>{title}</h3>
        <b className="sto-price">{money(price)}</b>
      </div>
      {children}
      {pending ? <p className="sto-pending">Your checkout for this is open and not paid yet. Nothing is yours, and nothing was charged, until Stripe confirms it.</p> : null}
      <button
        type="button"
        className="ac-btn ac-btn--wide sto-cta"
        disabled={busy || !adult || label !== undefined}
        onClick={async () => {
          setBusy(true);
          setError('');
          const res = await api<platform.PlusRedirect>('POST', '/api/v1/store/checkout', { product, adult, ...(itemId ? { itemId } : {}) });
          if (res.ok && res.data) window.location.assign(res.data.url);
          else {
            setError(res.message);
            setBusy(false);
          }
        }}
      >
        {/* A sold-out or owned drop says so whether or not the box is ticked. */}
        {busy ? 'Opening Stripe…' : (label ?? (!adult ? 'Tick 18 or older first' : pending ? 'Resume checkout' : `Buy for ${money(price)}`))}
      </button>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

function Shelf({ data }: { readonly data: Store }): ReactElement | null {
  const [adult, setAdult] = useState(false);
  const { season, starter, drops } = data;
  const pass = season && season.pass.price && !season.pass.owned ? season.pass.price : null;
  const forSale = !!pass || !!(starter && starter.price && !starter.bought) || drops.length > 0;
  // Tickets still buy things: the way on is the ticket shop.
  if (!forSale) {
    return (
      <div className="sto-stack">
        <Notice>{starter?.bought ? 'You have the starter pack. Nothing else is on sale right now.' : 'Nothing is on sale right now. Nothing on this page can charge you.'}</Notice>
        <Link className="ac-btn" href="/shop">
          Open the shop
        </Link>
      </div>
    );
  }
  return (
    <div className="sto-stack">
      <div className="ac-card sto-adult">
        <label className="ac-check">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>
            I am 18 or older
            <small>Buying is for adults. Everything free on Afterclass stays free at any age.</small>
          </span>
        </label>
      </div>
      {pass && season ? (
        <Offer title={`${season.name} pass`} price={pass} adult={adult} product="season" pending={season.pass.pending}>
          <p>
            Opens the pass track for {season.name}: {n(season.paid?.reduce((sum, t) => sum + t.tickets, 0) ?? 0)} tickets and {season.paid?.filter((t) => t.item).length ?? 0} items across{' '}
            {season.paid?.length ?? 0} tiers, unlocked by the same points as the free track. Tiers you already reached count.
          </p>
          <p className="sto-terms">
            <strong>One payment, no renewal.</strong> The season ends {dateOf(season.endsAt)}. Nothing in it is random, and nothing changes how a game plays.
          </p>
        </Offer>
      ) : null}
      {starter && starter.price && !starter.bought ? (
        <Offer title="Starter pack" price={starter.price} adult={adult} product="starter" pending={starter.pending}>
          <div className="sto-bundle">
            <span className="sto-thumb sto-thumb--big">
              <ItemArt art={starter.item.art} label={starter.item.name} />
            </span>
            <ul>
              <li>
                <Tickets amount={starter.tickets} /> tickets
              </li>
              <li>
                {starter.item.name}, which sells for <Tickets amount={starter.shopPrice} /> in the <Link href="/shop">shop</Link>
              </li>
            </ul>
          </div>
          <p>
            Together: <b>{n(starter.worth)} tickets’ worth</b> for {money(starter.price)}. Tickets are not sold on their own.
          </p>
          <p className="sto-terms">
            <strong>Once per account, one payment.</strong> If you already own {starter.item.name}, the pack is not offered to you.
          </p>
        </Offer>
      ) : null}
      {drops.map((drop) => (
        <Offer
          key={drop.item.id}
          title={`Drop: ${drop.item.name}`}
          price={drop.price}
          adult={adult}
          product="drop"
          itemId={drop.item.id}
          pending={drop.pending}
          label={drop.owned ? 'You have this one' : drop.pending ? undefined : drop.left === 0 ? 'Sold out' : undefined}
        >
          <div className="sto-bundle">
            <span className="sto-thumb sto-thumb--big">
              <ItemArt art={drop.item.art} label={drop.item.name} />
            </span>
            <div>
              <p className="sto-left">
                <b>{n(drop.left)}</b> of {n(drop.of)} left
              </p>
              {drop.item.description ? <p className="ac-small ac-dim">{drop.item.description}</p> : null}
            </div>
          </div>
          <p className="sto-terms">
            <strong>One payment.</strong> The count is the real one: a unit held by someone at checkout comes back if they do not pay within 31 minutes. When it reaches zero it is sold out.
          </p>
        </Offer>
      ))}
      <p className="ac-hint">
        Payment is taken by Stripe, shown at checkout as Link, the merchant of record. Afterclass never sees your card. <Link href="/terms#store">Store terms</Link>
      </p>
    </div>
  );
}

export function StorePage(): ReactElement {
  const { player } = usePlayer();
  const loaded = useApi<Store>(player ? '/api/v1/store' : null);
  const data = loaded.data;
  const [back] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('checkout') === 'done');
  return (
    <Room room="store" lede="Real prices, true counts, no random rewards. The season’s free track is for everyone.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={loaded.error}>
        {data ? (
          <div className="ac-cols ac-cols--even">
            <div className="sto-stack">
              {back ? (
                <Notice>
                  Thanks. Stripe is confirming your payment; it can take a minute to show here.{' '}
                  <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={loaded.reload}>
                    Check again
                  </button>
                </Notice>
              ) : null}
              {data.season ? <Season season={data.season} reload={loaded.reload} /> : <Notice>No season is running right now.</Notice>}
            </div>
            <Section title="For sale">
              <Shelf data={data} />
            </Section>
          </div>
        ) : null}
      </Gate>
    </Room>
  );
}
