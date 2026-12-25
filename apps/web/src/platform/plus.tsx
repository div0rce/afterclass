'use client';

// apps/web — Afterclass+ (docs/PAYMENTS.md). The price, what it renews at and how to cancel sit next
// to the button, before anyone pays (ADR-0015 rules 2 and 3). Paying and cancelling both happen on
// Stripe's own pages: this page never sees a card. Every date and amount shown came from the API,
// which read it from Stripe.
import './plus.css';
import { useState, type ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { Gate, Notice, Room, Section, Tickets } from './ui';

type Page = platform.PlusResponse;

const dateOf = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const priceOf = (page: Page): string => (page.price ? `${platform.formatPrice(page.price.amountCents, page.price.currency)} a ${page.price.interval}` : '');

/** Off to a Stripe-hosted page: Checkout to subscribe, the Customer Portal to manage or cancel. */
async function go(path: string, payload: unknown, fail: (message: string) => void): Promise<void> {
  const res = await api<platform.PlusRedirect>('POST', path, payload);
  if (res.ok && res.data) window.location.assign(res.data.url);
  else fail(res.message);
}

function Perks({ data }: { readonly data: Page }): ReactElement {
  return (
    <ul className="plus-perks">
      <li>
        <Tickets amount={data.perks.tickets} sign />
        <span>every month you pay for, on the day it is paid</span>
      </li>
      {data.perks.item ? (
        <li>
          <Sprite name="star" size={18} />
          <span>The {data.perks.item.name} frame with your first month, yours to keep</span>
        </li>
      ) : null}
      <li>
        <Sprite name="crown" size={18} />
        <span>A Plus badge, colors and card styles for your profile while you subscribe</span>
      </li>
      <li>
        <Sprite name="eye" size={18} />
        <span>No ads. Afterclass shows none today, and subscribers will never see them</span>
      </li>
      <li className="plus-perk-dim">
        <Sprite name="shield" size={18} />
        <span>Nothing that changes how a game plays. Same cooldowns, same rules, same boards</span>
      </li>
    </ul>
  );
}

function Subscribe({ data }: { readonly data: Page }): ReactElement {
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const price = priceOf(data);
  return (
    <form
      className="ac-card ac-form plus-buy"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        await go('/api/v1/plus/checkout', { adult }, (message) => {
          setError(message);
          setBusy(false);
        });
      }}
    >
      <p className="plus-price">
        <b>{data.price ? platform.formatPrice(data.price.amountCents, data.price.currency) : ''}</b>
        <span>a {data.price?.interval}</span>
      </p>
      <label className="ac-check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required />
        <span>
          I am 18 or older
          <small>Afterclass+ is for adults. Everything free on Afterclass stays free at any age.</small>
        </span>
      </label>
      <button type="submit" className="ac-btn ac-btn--wide plus-cta" disabled={busy || !adult}>
        {busy ? 'Opening Stripe…' : `Subscribe for ${price}`}
      </button>
      <p className="plus-disclosure">
        <strong>Renews automatically.</strong> You pay {price}, plus any sales tax Stripe shows at checkout before you pay. It renews every{' '}
        {data.price?.interval} on the day you subscribed, at the same price, until you cancel. Cancel any time from this page with Manage subscription: it
        stops the next renewal and you keep Plus until the end of the {data.price?.interval} you paid for.
      </p>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <p className="ac-hint">
        Payment is taken by Stripe, shown at checkout as Link, the merchant of record. Afterclass never sees your card. <Link href="/terms#plus">Subscription terms</Link>
      </p>
    </form>
  );
}

function Mine({ data }: { readonly data: Page }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { me } = data;
  const end = me.periodEnd ? dateOf(me.periodEnd) : '';
  const manage = (
    <button
      type="button"
      className="ac-btn ac-btn--wide"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void go('/api/v1/plus/portal', {}, (message) => {
          setError(message);
          setBusy(false);
        });
      }}
    >
      {busy ? 'Opening Stripe…' : 'Manage subscription'}
    </button>
  );
  return (
    <section className="ac-card plus-mine">
      <div className="plus-mine-head">
        <span className="plus-badge">
          <Sprite name="plus" size={16} /> Plus
        </span>
        <h2 className="plus-h">{me.paymentFailed ? 'Your renewal did not go through' : me.plus ? 'You have Afterclass+' : !me.billing ? 'Your Afterclass+ ended' : me.status === 'paused' ? 'Your Afterclass+ is paused' : 'Your renewal did not go through'}</h2>
      </div>
      {me.paymentFailed && me.plus ? (
        <Notice tone="bad">
          Your card was declined. You keep Afterclass+ until <b>{dateOf(me.paymentFailed.graceEnds)}</b> while Stripe tries it again. Update your card in Manage subscription to stay subscribed.
        </Notice>
      ) : null}
      {me.plus && !me.paymentFailed && !me.cancelAtPeriodEnd ? (
        <p>
          Renews on <b>{end}</b>
          {me.price ? ` at ${platform.formatPrice(me.price.amountCents, me.price.currency)}` : ''}, plus any sales tax. Cancel before then and you will not be charged again.
        </p>
      ) : null}
      {me.plus && !me.paymentFailed && me.cancelAtPeriodEnd ? (
        <p>
          Cancelled. It will not renew. You keep Plus until <b>{end}</b>.
        </p>
      ) : null}
      {!me.plus && me.billing ? (
        <p>{me.status === 'paused' ? 'Nothing is charged while it is paused.' : 'Stripe will try your card again.'} Update your card in Manage subscription, or cancel there.</p>
      ) : null}
      {!me.plus && !me.billing && end ? <p className="ac-dim">It ended on {end}. Your frame and every ticket you got are still yours.</p> : null}
      {me.canManage ? manage : null}
      <p className="ac-hint">Manage subscription opens Stripe: cancel in two clicks, change your card or see your receipts.</p>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </section>
  );
}

export function Plus(): ReactElement {
  const { player } = usePlayer();
  const loaded = useApi<Page>(player ? '/api/v1/plus' : null);
  const data = loaded.data;
  // Back from Checkout: Stripe tells us by webhook, which can take a few seconds to land.
  // Read once on the client; it only shows after the page's data loads, so the server render never differs.
  const [back] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('checkout') === 'done');
  return (
    <Room room="plus" title="Afterclass+" lede="Tickets every month, a frame to keep and no ads. Cancel any time, right here.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={loaded.error}>
        {data ? (
          <div className="ac-cols ac-cols--even">
            <div className="plus-stack">
              {back && !data.me.plus ? (
                <Notice>
                  Thanks. Stripe is confirming your payment; it can take a minute to show here.{' '}
                  <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={loaded.reload}>
                    Check again
                  </button>
                </Notice>
              ) : null}
              {data.me.status ? <Mine data={data} /> : null}
              {/* One that can still bill is managed, not bought again: a second would charge twice. */}
              {data.me.plus || data.me.billing ? null : data.open ? (
                <Subscribe data={data} />
              ) : (
                <>
                  <Notice>Subscriptions are not open yet. Nothing on this page can charge you.</Notice>
                  <Link className="ac-btn" href="/arcade">
                    Play for tickets
                  </Link>
                </>
              )}
            </div>
            <Section title="What you get">
              <div className="ac-card">
                <Perks data={data} />
              </div>
            </Section>
          </div>
        ) : null}
      </Gate>
    </Room>
  );
}
