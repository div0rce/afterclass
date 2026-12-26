'use client';

// apps/web — a slot's line (docs/SPONSORS.md): "Presented by <sponsor>" while a sponsor's placement is
// live, otherwise a house line from Afterclass. Always labelled for what it is (ADR-0015 rule 6), drawn
// as a ticket stub of its own (sponsor.css) so it is never taken for the game around it, and loaded in
// the browser so the one request is the one view counted.
import './sponsor.css';
import { useEffect, useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { DealKey, dealLine } from './shop-deal';

/** A shop's deal: taken on a tap, kept under You, and used from here or there. */
function CouponOffer({ id, offer }: { readonly id: string; readonly offer: string }): ReactElement {
  const [got, setGot] = useState<platform.PlayerCoupon | null>(null);
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const claim = (): void => {
    setBusy(true);
    void api<platform.PlayerCoupon>('POST', `/api/v1/slots/coupon/${encodeURIComponent(id)}`, {}).then((res) => {
      setBusy(false);
      if (res.ok && res.data) return setGot(res.data);
      setSaid(res.status === 401 ? 'Sign in to get this deal.' : res.message);
    });
  };
  return (
    <div className="ac-slot-coupon">
      <span className="ac-slot-offer">
        <b>Offer:</b> {offer}
      </span>
      {got ? (
        <span className="ac-slot-claimed">
          <DealKey coupon={got} onChange={setGot} className="ac-slot-go" />
          <span className="ac-small">{dealLine(got)} It is also under You.</span>
        </span>
      ) : (
        <button type="button" className="ac-slot-go" disabled={busy} onClick={claim}>
          Get this deal
        </button>
      )}
      {said ? (
        <span className="ac-small" role="status">
          {said}
        </span>
      ) : null}
    </div>
  );
}

/** The line itself, for a line the server already chose. */
export function SlotLineView({ line }: { readonly line: platform.SlotLine }): ReactElement {
  if (line.kind === 'sponsor') {
    return (
      <aside className="ac-slot" aria-label={`Sponsored: presented by ${line.sponsor}`} data-kind="sponsor" data-coupon={line.coupon ? '' : undefined}>
        <div className="ac-slot-in">
          <span className="ac-slot-tag">Sponsored</span>
          {/* A file on Afterclass itself (docs/SPONSORS.md §3): no third party sees who looked. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {line.image ? <img className="ac-slot-img" src={line.image} alt="" width={28} height={28} /> : null}
          <span className="ac-slot-text">
            Presented by <strong>{line.sponsor}</strong>
            <span className="ac-slot-sub">{line.text}</span>
          </span>
          {/* Through our counter, then on to the sponsor's site. */}
          <a className="ac-slot-go" href={line.href} rel="sponsored noopener noreferrer" target="_blank">
            Visit<span className="ac-sr"> {line.sponsor} (opens their site)</span>
          </a>
          {line.coupon ? <CouponOffer id={line.id} offer={line.coupon} /> : null}
        </div>
      </aside>
    );
  }
  return (
    <aside className="ac-slot" aria-label="From Afterclass" data-kind="house">
      <div className="ac-slot-in">
        <span className="ac-slot-tag">From Afterclass</span>
        <span className="ac-slot-text">
          <span className="ac-slot-sub">{line.text}</span>
        </span>
        <a className="ac-slot-go" href={line.href}>
          {line.cta}
        </a>
      </div>
    </aside>
  );
}

/** Asks for the slot's line once and shows it; nothing while it loads or if it cannot be had. */
export function SlotLine({ slot, event }: { readonly slot: platform.SponsorSlot; readonly event?: string }): ReactElement | null {
  const [line, setLine] = useState<platform.SlotLine | null>(null);
  useEffect(() => {
    let active = true;
    void api<platform.SlotResponse>('POST', `/api/v1/slots/${slot}`, event ? { event } : {}).then((res) => {
      if (active) setLine(res.data?.line ?? null);
    });
    return () => {
      active = false;
    };
  }, [slot, event]);
  return line ? <SlotLineView line={line} /> : null;
}

/** A deal used on this page, and the list it was used from. */
export interface DealsChanged {
  readonly from: platform.CouponsResponse | null | undefined;
  readonly deals: ReadonlyMap<string, platform.PlayerCoupon>;
}

/** The deals to show: what this page changed counts until the server answers again. One that is over leaves the list. */
export function dealsNow(list: DealsChanged['from'], changed: DealsChanged | null): platform.PlayerCoupon[] {
  const mine = changed?.from === list ? changed?.deals : undefined;
  return (list?.coupons ?? []).map((c) => mine?.get(c.id) ?? c).filter((c) => c.state !== 'over');
}

/** The player's deals, on the You page. Nothing at all when they hold none. */
export function MyCoupons(): ReactElement | null {
  const mine = useApi<platform.CouponsResponse>('/api/v1/coupons');
  const [changed, setChanged] = useState<DealsChanged | null>(null);
  const coupons = dealsNow(mine.data, changed);
  if (coupons.length === 0) return null;
  return (
    <section className="ac-card ac-coupons" aria-label="Your deals">
      <h2 className="ac-small">Your deals</h2>
      <ul>
        {coupons.map((c) => (
          <li key={c.id}>
            <span>
              <b>{c.sponsor}</b>: {platform.dealText(c.offer, c.minCents)}
            </span>
            <span className="ac-dim ac-small">{dealLine(c)}</span>
            <DealKey coupon={c} onChange={(now) => setChanged((had) => ({ from: mine.data, deals: new Map(had?.from === mine.data ? had?.deals : []).set(now.id, now) }))} className="ac-btn ac-btn--small" />
          </li>
        ))}
      </ul>
    </section>
  );
}
