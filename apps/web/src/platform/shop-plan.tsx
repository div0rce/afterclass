'use client';

// apps/web — a shop's own page for its plan (docs/SPONSORS.md §14). The address is the key: there is
// no account. One stage says whether the deal is on, until when and what it renews at; under it sit
// the one thing to do next, then cancel and the card. Every state and every date comes from the
// API, which stores them only as Stripe has them. Coming back from Stripe's page marks nothing.
import './shop-plan.css';
import { useEffect, useState, type ReactElement } from 'react';
import { useParams } from 'next/navigation';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { ShopScene } from './shop-art';
import { ShopSales } from './shop-sales';
import { roomStyle } from './ui';
import { Bones } from './bones';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const day = (iso: string | null): string => (iso ? DAY.format(new Date(iso)) : '');
const CONTACT = 'hello@afterclass.lol';

export type PlanFace = 'pending' | 'on' | 'paused' | 'ending' | 'late' | 'off';

/** The one state the stage shows. A paused plan whose paid month has not run out is still on. */
export function planFace(p: platform.ShopPlanResponse): PlanFace {
  if (p.status === 'pending') return 'pending';
  if (p.status === 'ended') return p.live ? 'ending' : 'off';
  if (p.status === 'past_due') return 'late';
  // A plan set to end says so first, paused or not: its end date and the way to take it back are what matter.
  if (p.cancelAtPeriodEnd) return 'ending';
  if (p.pausedUntil) return 'paused';
  return p.live ? 'on' : 'late';
}

/** What the plan renews at, in words: "$49 a month". Empty before Stripe has said. */
export function planPrice(p: platform.ShopPlanResponse): string {
  const text = p.amountCents && p.currency ? platform.planPriceText({ amountCents: p.amountCents, currency: p.currency }) : null;
  return text ? `${text} a ${p.interval}` : '';
}

/** The line under the lamp. */
export function planLine(p: platform.ShopPlanResponse, face: PlanFace = planFace(p)): string {
  const price = planPrice(p);
  switch (face) {
    case 'pending':
      return 'Not paid yet. Your deal turns on when the payment goes through.';
    case 'on':
      return `Renews ${day(p.periodEnd)}${price ? ` at ${price}` : ''}.`;
    case 'paused':
      return `${p.live ? `On until ${day(p.liveUntil)}, then off` : 'Off'}. No charge until ${day(p.pausedUntil)}, then ${price || 'your plan'} again.`;
    case 'ending':
      return p.live ? `On until ${day(p.liveUntil)}. Then it ends and you are not charged again.` : 'Ended.';
    case 'late':
      return p.live ? 'Your card did not go through. Fix it to keep your deal on.' : 'Off: the last payment did not go through.';
    case 'off':
      return 'Ended. You are not being charged.';
  }
}

/**
 * The shop's last month (docs/SPONSORS.md §16). Deals activated is always there, a zero included: it is
 * what the plan is for, and it is never called a sale (§9.1). The rest show when there is something to count.
 */
export function ShopMonth({ proof }: { readonly proof: platform.ShopProof }): ReactElement {
  const rows: Array<readonly [string, number, string]> = [
    ['activated', proof.redeemed, proof.redeemed === 1 ? 'deal activated' : 'deals activated'],
    ['claimed', proof.claimed, proof.claimed === 1 ? 'deal taken' : 'deals taken'],
    ['visits', proof.visits, proof.visits === 1 ? 'scan' : 'scans'],
    ['views', proof.views, proof.views === 1 ? 'view' : 'views'],
  ];
  return (
    <section className="spl-month" aria-label={`Your ${platform.monthName(proof.month)}`}>
      <h2 className="spl-month-name">{platform.monthName(proof.month)}</h2>
      <ul>
        {rows
          .filter(([key, n]) => key === 'activated' || n > 0)
          .map(([key, n, label]) => (
            <li key={key}>
              <b>{n.toLocaleString('en-US')}</b> {label}
            </li>
          ))}
      </ul>
    </section>
  );
}

type Go = platform.PlanGoResponse;

export function ShopPlan({ plan, token, justPaid, said = '', onChange }: { readonly plan: platform.ShopPlanResponse; readonly token: string; readonly justPaid: boolean; readonly said?: string; readonly onChange: (next: platform.ShopPlanResponse | null) => void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<'cancel' | null>(null);
  const face = planFace(plan);
  const base = `/api/v1/partners/plan/${encodeURIComponent(token)}`;

  const change = async (what: 'resume' | 'cancel' | 'keep' | 'register/disconnect', body: Record<string, unknown> = {}): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<platform.ShopPlanResponse>('POST', `${base}/${what}`, body);
    setBusy(false);
    setAsking(null);
    if (res.ok && res.data) return onChange(res.data);
    setNote(res.message);
    onChange(null);
  };
  const go = async (what: 'pay' | 'portal' | 'register'): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<Go>('POST', `${base}/${what}`, {});
    if (res.ok && res.data) return window.location.assign(res.data.url);
    setBusy(false);
    setNote(res.message);
  };

  const lit = plan.live;
  const running = plan.status === 'active' || plan.status === 'past_due';
  return (
    <>
      <section className="spl-stage" data-face={face} data-lit={lit}>
        <div className="spl-front">
          <ShopScene className="spl-scene" look={plan.look} name={plan.shop} sign shut={!lit} fit="xMidYMid meet" height={376} />
          <span className="spl-lamp" aria-hidden="true">
            {lit ? 'ON' : 'OFF'}
          </span>
        </div>
        <p className="ac-sr">{plan.shop}</p>
        <h1 className="spl-state">Your deal is {lit ? 'on' : 'off'}</h1>
        <p className="spl-line">{face === 'pending' && justPaid ? 'Waiting for Stripe to confirm the payment. This takes a few seconds.' : planLine(plan, face)}</p>
        {face === 'pending' && !justPaid ? (
          <button type="button" className="ac-btn ac-btn--wide spl-key" disabled={busy} onClick={() => void go('pay')}>
            Pay on Stripe
          </button>
        ) : null}
        {face === 'late' ? (
          <button type="button" className="ac-btn ac-btn--wide spl-key" disabled={busy} onClick={() => void go('portal')}>
            Fix your card
          </button>
        ) : null}
        {face === 'paused' ? (
          <button type="button" className="ac-btn ac-btn--wide spl-key" disabled={busy} onClick={() => void change('resume')}>
            Start again now
          </button>
        ) : null}
        {face === 'ending' && plan.status === 'active' ? (
          <button type="button" className="ac-btn ac-btn--wide spl-key" disabled={busy} onClick={() => void change('keep')}>
            Keep my deal on
          </button>
        ) : null}
        {note || said ? (
          <p className="spl-note" role="alert">
            {note || said}
          </p>
        ) : null}
      </section>

      {plan.proof ? <ShopMonth proof={plan.proof} /> : null}

      {plan.status !== 'pending' ? (
        <ShopSales months={plan.months} register={running ? plan.register : null} busy={busy} onConnect={() => void go('register')} onDisconnect={() => void change('register/disconnect')} />
      ) : null}

      {running ? (
        <section className="spl-desk" aria-label="Manage your plan">
          {face !== 'ending' ? (
            asking === 'cancel' ? (
              <div className="spl-ask">
                <p>{face !== 'late' && plan.live && plan.liveUntil ? `Your deal stays on until ${day(plan.liveUntil)}, then your plan ends. You are not charged again.` : 'Your plan ends now and your deal goes off. You are not charged again.'}</p>
                <button type="button" className="ac-btn ac-btn--wide ac-btn--bad" disabled={busy} onClick={() => void change('cancel')}>
                  Cancel my plan
                </button>
                <button type="button" className="spl-quiet" onClick={() => setAsking(null)}>
                  Never mind
                </button>
              </div>
            ) : (
              <button type="button" className="ac-btn ac-btn--wide" disabled={busy} onClick={() => setAsking('cancel')}>
                Cancel
              </button>
            )
          ) : null}
          <button type="button" className="ac-btn ac-btn--wide" disabled={busy} onClick={() => void go('portal')}>
            Card and receipts
          </button>
        </section>
      ) : null}

      {plan.status !== 'ended' ? (
        <p className="spl-terms">{plan.terms.join(' ')}</p>
      ) : null}
      <p className="spl-help">
        {plan.status === 'ended' ? 'Want it back on? ' : 'Stuck? '}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
      </p>
    </>
  );
}

export function ShopPlanRoom(): ReactElement {
  const { token } = useParams<{ token: string }>();
  const loaded = useApi<platform.ShopPlanResponse>(`/api/v1/partners/plan/${encodeURIComponent(token)}`);
  const [changed, setChanged] = useState<platform.ShopPlanResponse | null>(null);
  const [justPaid, setJustPaid] = useState(false);
  const [said, setSaid] = useState('');
  const plan = changed ?? loaded.data ?? null;
  const { reload } = loaded;

  // Back from Stripe's page: nothing is marked paid by arriving. Ask a few times while Stripe's own word comes in.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('paid')) return;
    window.history.replaceState(null, '', window.location.pathname);
    let tries = 0;
    const first = window.setTimeout(() => setJustPaid(true), 0);
    const timer = window.setInterval(() => {
      tries += 1;
      reload();
      if (tries >= 6) {
        window.clearInterval(timer);
        setJustPaid(false);
      }
    }, 2500);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [reload]);

  // Back from the register's own page. That it is connected shows in the numbers; only a no needs words.
  useEffect(() => {
    const came = new URLSearchParams(window.location.search).get('register');
    if (!came) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (came === 'on') return;
    const first = window.setTimeout(() => setSaid(came === 'no' ? 'Not connected. You can do it any time.' : 'That did not go through. Try connecting again.'), 0);
    return () => window.clearTimeout(first);
  }, []);

  return (
    <div className="ac-room spl" style={roomStyle('partners')}>
      <title>Your plan · Afterclass</title>
      {loaded.data === undefined ? (
        <Bones />
      ) : !plan ? (
        <section className="spl-stage" data-face="none" data-lit="false">
          <div className="spl-none" aria-hidden="true">
            <span className="spl-missing">?</span>
          </div>
          <h1 className="spl-state">{loaded.status === 404 ? 'This link is not a plan' : 'This did not load'}</h1>
          <p className="spl-line">{loaded.status === 404 ? 'Links are replaced when a new one is made. Ask us for yours.' : loaded.error || 'Try again in a minute.'}</p>
          <a className="ac-btn ac-btn--wide spl-key" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>
        </section>
      ) : (
        <ShopPlan
          plan={plan}
          token={token}
          justPaid={justPaid && plan.status === 'pending'}
          said={said}
          onChange={(next) => {
            setSaid('');
            setChanged(next);
            if (!next) reload();
          }}
        />
      )}
    </div>
  );
}
