'use client';

// apps/web — a player uses a shop's deal (docs/SPONSORS.md §9.1). One key: it asks first, since a use
// is spent when it starts, then the phone is the screen the cashier looks at. The shop in
// its own look, the deal and its least order as large as they go, and a clock running down from what the server says is left. It moves the whole time,
// so a picture of it does not pass for it, and only the last screen opened shows it.
import './shop-deal.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api } from './api';
import { usePlayer } from './player';
import { ShopScene } from './shop-art';
import { Notice } from './ui';

const CHECK_MS = 10_000;
const FULL_MS = platform.DEAL_ACTIVE_MINUTES * 60_000;

/** "9:05", from the milliseconds left. It never shows more than there is, and ends on 0:00. */
export function clockLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const CAMPUS_DAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Where a deal stands, in one line: what it is good for, or when it comes back. */
export function dealLine(c: Pick<platform.PlayerCoupon, 'state' | 'every' | 'redeemBy' | 'againOn'>): string {
  if (c.state === 'over') return 'Over.';
  if (c.state === 'active') return 'On now.';
  if (c.state === 'used') return c.againOn ? `Used. Yours again ${CAMPUS_DAY.format(new Date(`${c.againOn}T00:00:00Z`))}.` : 'Used.';
  return c.every === 'once' ? `Good once, by ${DAY.format(new Date(c.redeemBy))}.` : `${platform.DEAL_EVERY_LABEL[c.every]}.`;
}

/** What the key says for a deal: nothing when there is nothing to press. */
export function dealKey(state: platform.DealState): string | null {
  return state === 'ready' ? 'Activate' : state === 'active' ? 'Show it' : null;
}

function newScreen(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The shop's front with rays turning behind it: the same picture before and while the deal runs. */
function Front({ coupon }: { readonly coupon: platform.PlayerCoupon }): ReactElement {
  return (
    <div className="shc-scene" data-look="live">
      <span className="shc-rays" aria-hidden="true" />
      <ShopScene className="shc-shop" look={coupon.look} name={coupon.sponsor} sign fit="xMidYMin meet" height={376} />
    </div>
  );
}

function Deal({ coupon }: { readonly coupon: platform.PlayerCoupon }): ReactElement {
  return (
    <>
      <h2 className="shc-deal" data-long={coupon.offer.length > 28}>
        {coupon.offer}
      </h2>
      {coupon.minCents === null ? null : <p className="shc-min">{platform.dealMinimum(coupon.minCents)}</p>}
      <p className="shc-at">at {coupon.sponsor}</p>
    </>
  );
}

/** Asked once, before the deal starts. */
export function DealAsk({ coupon, busy, note, go, close }: { readonly coupon: platform.PlayerCoupon; readonly busy: boolean; readonly note: string; readonly go: () => void; readonly close: () => void }): ReactElement {
  return (
    <>
      <Front coupon={coupon} />
      <div className="shc-body">
        <Deal coupon={coupon} />
        <p className="shc-how">{platform.DEAL_EVERY_LABEL[coupon.every]}, for {platform.DEAL_ACTIVE_MINUTES} minutes. Start it when you pay.</p>
        {note ? <Notice tone="bad">{note}</Notice> : null}
        <button type="button" className="shc-key" disabled={busy} onClick={go}>
          Activate
        </button>
        <button type="button" className="shc-key shc-key--quiet" onClick={close}>
          Not yet
        </button>
      </div>
    </>
  );
}

/** What the cashier looks at: whose it is, and how long it has left. There is no code to read or type. */
export function DealLive({ coupon, name, left, close }: { readonly coupon: platform.PlayerCoupon; readonly name: string; readonly left: number; readonly close: () => void }): ReactElement {
  return (
    <>
      <Front coupon={coupon} />
      <div className="shc-body">
        <Deal coupon={coupon} />
        <p className="shc-who">{name}</p>
        <p className="shc-clock" role="timer" data-look="live">
          <span className="shc-run" style={{ transform: `scaleX(${Math.min(1, left / FULL_MS)})` }} aria-hidden="true" />
          <strong>{clockLeft(left)}</strong>
        </p>
        <button type="button" className="shc-key shc-key--quiet" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}

/** Another phone or tab opened it since: this one shows no deal, only the way to bring it back. */
export function DealElsewhere({ busy, note, take, close }: { readonly busy: boolean; readonly note: string; readonly take: () => void; readonly close: () => void }): ReactElement {
  return (
    <div className="shc-body">
      <h2 className="shc-deal" data-long>
        Open on another screen
      </h2>
      {note ? <Notice tone="bad">{note}</Notice> : null}
      <button type="button" className="shc-key" disabled={busy} onClick={take}>
        Show it here
      </button>
      <button type="button" className="shc-key shc-key--quiet" onClick={close}>
        Close
      </button>
    </div>
  );
}

/** Keep the phone awake while the deal is up, where the browser can. */
function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let off = false;
    const ask = (): void => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((got) => (off ? void got.release() : (lock = got)), () => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      off = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => undefined);
    };
  }, [on]);
}

/** The key that uses a deal, and the screen it opens. Draws no key for a deal that is used or over. */
export function DealKey({ coupon, onChange, className }: { readonly coupon: platform.PlayerCoupon; readonly onChange: (coupon: platform.PlayerCoupon) => void; readonly className: string }): ReactElement | null {
  const { player } = usePlayer();
  const ref = useRef<HTMLDialogElement>(null);
  const screen = useRef('');
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'ask' | 'live' | 'elsewhere'>('ask');
  const [left, setLeft] = useState(coupon.activeMs);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const change = useRef(onChange);
  useEffect(() => {
    change.current = onChange;
  });

  // Counted from what the server said is left, so a phone with a wrong clock still closes on time.
  useEffect(() => {
    if (coupon.activeMs <= 0) return;
    const end = performance.now() + coupon.activeMs;
    const tick = (): void => {
      const now = Math.max(0, end - performance.now());
      setLeft(now);
      if (now > 0) return;
      clearInterval(timer);
      ref.current?.close();
      change.current({ ...coupon, state: coupon.every === 'any' ? 'ready' : 'used', activeMs: 0 });
    };
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [coupon]);

  const start = useCallback((): void => {
    screen.current ||= newScreen();
    setBusy(true);
    setNote('');
    void api<platform.ActivateResponse>('POST', `/api/v1/coupons/${encodeURIComponent(coupon.id)}/activate`, { screen: screen.current }).then((res) => {
      setBusy(false);
      if (!res.ok || !res.data) return setNote(res.message);
      setLeft(res.data.coupon.activeMs);
      setMode('live');
      change.current(res.data.coupon);
    });
  }, [coupon.id]);

  const live = open && mode === 'live';
  useAwake(live);
  // One screen at a time: this one steps down when another has opened the deal.
  useEffect(() => {
    if (!live) return;
    const check = (): void => {
      void api<platform.ScreenResponse>('GET', `/api/v1/coupons/${encodeURIComponent(coupon.id)}/screen?screen=${screen.current}`).then((res) => {
        if (res.ok && res.data && !res.data.here && res.data.activeMs > 0) setMode('elsewhere');
      });
    };
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [live, coupon.id]);

  const { state } = coupon;
  const label = dealKey(state);
  const show = (): void => {
    setNote('');
    // A deal already running opens where it was left: no question, straight to its screen.
    setMode(state === 'active' ? 'elsewhere' : 'ask');
    if (state === 'active') start();
    setOpen(true);
    ref.current?.showModal();
  };
  const close = (): void => ref.current?.close();
  if (!label && !open) return null;
  return (
    <>
      {label ? (
        <button type="button" className={className} onClick={show}>
          {label}
        </button>
      ) : null}
      <dialog ref={ref} className="shc" style={{ '--shop': coupon.look.color } as CSSProperties} aria-label={`${platform.dealText(coupon.offer, coupon.minCents)} at ${coupon.sponsor}`} onClose={() => setOpen(false)}>
        {!open ? null : mode === 'ask' ? (
          <DealAsk coupon={coupon} busy={busy} note={note} go={start} close={close} />
        ) : mode === 'live' ? (
          <DealLive coupon={coupon} name={player ? `@${player.card.handle}` : ''} left={left} close={close} />
        ) : busy ? null : (
          <DealElsewhere busy={busy} note={note} take={start} close={close} />
        )}
      </dialog>
    </>
  );
}
