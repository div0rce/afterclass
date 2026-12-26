'use client';

// apps/web — the page a drop's code opens (docs/DROPS.md). Art first (docs/DESIGN.md): the item on a
// plinth, stamped with its date and the server's count of claims, and one key. Signed out, it asks for a sign-in and comes back
// here. A sponsor's offer beside it is labelled as one.
//
// A tap of a tag, or a scan of a rotating code, arrives with proof in the address (§8). The page hands
// it to the server at once, keeps the hold it gets back in the address in place of the proof, and the
// claim spends that hold. A spot of a season shows its set as the items themselves (§9).
import './drop.css';
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { drops, platform } from '@quad/core';
import { api, useApi } from './api';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
import { ShopScene } from './shop-art';
import { DealKey, dealLine } from './shop-deal';
import { Gate, Notice, SignInLink, roomStyle } from './ui';

const when = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "1 person has claimed this", from the server's count. */
export function claimedLine(n: number): string {
  if (n === 0) return 'Nobody has claimed this yet.';
  return n === 1 ? '1 person has claimed this.' : `${n.toLocaleString('en-US')} people have claimed this.`;
}

/** The count on the stamp: the server's number, and nothing when nobody has claimed yet. */
export const claimedCount = (n: number): string => `${n.toLocaleString('en-US')} claimed`;

/** The date an item is stamped with: the day its drop opened. */
export const stamp = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }).toUpperCase();

/** What the page says about claiming, and whether it shows the button. */
export function claimStatus(drop: Pick<drops.DropView, 'state' | 'mine' | 'blocked' | 'startsAt' | 'campus'> & Partial<Pick<drops.DropView, 'kind' | 'hold'>>): { readonly line: string; readonly action: 'claim' | 'signin' | null } {
  if (drop.mine) return { line: drop.mine.rare ? `You rolled the rare one. Claimed ${when(drop.mine.claimedAt)}.` : `It's yours. Claimed ${when(drop.mine.claimedAt)}.`, action: null };
  if (drop.state === 'ended') return { line: 'This drop has ended.', action: null };
  if (drop.state === 'upcoming') return { line: `This drop opens ${when(drop.startsAt)}.`, action: null };
  if (drop.blocked === 'other_campus') return { line: `This drop is for ${drop.campus} accounts.`, action: null };
  const kind = drop.kind ?? 'code';
  // A tag or a rotating code is claimed with a tap that is still held. Without one, the way on is back to the tag.
  if (kind !== 'code' && drop.hold !== 'ok') {
    const again = kind === 'tag' ? 'tap the tag' : 'scan the code on the screen';
    return { line: drop.hold === 'gone' ? `That ran out. ${again[0]?.toUpperCase()}${again.slice(1)} again.` : `To claim it, ${again}.`, action: null };
  }
  if (drop.blocked === 'signed_out') return { line: kind === 'code' ? `Sign in with your ${drop.campus} email to claim it.` : `Got it. Sign in with your ${drop.campus} email in the next 15 minutes.`, action: 'signin' };
  return { line: 'One per account. Free.', action: 'claim' };
}

/** The odds of the rare colour, as the server rolls them. */
export const rareLine = (oneIn: number): string => `1 in ${oneIn.toLocaleString('en-US')} claims gets this colour.`;

/** The set in words, for a screen reader: the row of items says the same thing to the eye. */
export function setLabel(set: Pick<drops.SeasonSet, 'name' | 'spots' | 'bonus'>): string {
  const found = set.spots.filter((s) => s.found).length;
  return `${set.name}: ${found} of ${set.spots.length} found.${set.bonus.earned ? ' You have the set.' : ''}`;
}

/** What a tap or a scan carried in the address: a tag's proof, a rotating code, or a hold from before. */
export function arrival(search: string): { readonly tap: { e: string; c: string } | { r: string } | null; readonly hold: string | null } {
  const q = new URLSearchParams(search);
  const [e, c, r, h] = [q.get('e'), q.get('c'), q.get('r'), q.get('h')];
  return { tap: e && c ? { e, c } : r ? { r } : null, hold: h };
}

/** Where a set's row leads: its page, naming the campus so a visitor with no account sees the same set. */
export function setHref(set: Pick<drops.SeasonSet, 'hunt' | 'campus'>): string {
  return `${set.hunt ? '/hunt' : '/drops'}${set.campus ? `?campus=${encodeURIComponent(set.campus)}` : ''}`;
}

/** The season's set as its items: found ones in colour, the rest as shapes to find, and the bonus last. */
export function SetRow({ set }: { readonly set: drops.SeasonSet }): ReactElement {
  return (
    <Link className="drop-set" href={setHref(set)} aria-label={setLabel(set)}>
      {set.spots.map((spot, i) => (
        <span key={i} className="drop-set-spot" data-found={spot.found}>
          <ItemArt art={spot.item.art} />
        </span>
      ))}
      <span className="drop-set-spot drop-set-bonus" data-found={set.bonus.earned}>
        <ItemArt art={set.bonus.item.art} />
      </span>
    </Link>
  );
}

export function Offer({ coupon }: { readonly coupon: NonNullable<drops.DropView['coupon']> }): ReactElement {
  const [code, setCode] = useState<platform.PlayerCoupon | null>(null);
  const [note, setNote] = useState('');
  const take = async (): Promise<void> => {
    const res = await api<platform.PlayerCoupon>('POST', `/api/v1/slots/coupon/${coupon.placementId}`, {});
    if (res.ok && res.data) setCode(res.data);
    else setNote(res.message);
  };
  return (
    <aside className="drop-offer" aria-label={`Sponsored: an offer from ${coupon.sponsor}`}>
      <div className="drop-offer-stub">
        {/* The shop as it is drawn everywhere else: its food, its color, its logo once it has one. */}
        <ShopScene className="drop-offer-shop" look={coupon.look} name={coupon.sponsor} fit="xMidYMin slice" height={376} />
        <div className="drop-offer-who">
          <span className="ac-slot-tag">Sponsored</span>
          <p className="drop-offer-by">
            Presented by <strong>{coupon.sponsor}</strong>
          </p>
        </div>
      </div>
      <div className="drop-offer-body">
        <p className="drop-offer-deal">{coupon.offer}</p>
        {code ? (
          <>
            <DealKey coupon={code} onChange={setCode} className="ac-btn ac-btn--small" />
            <p className="drop-code ac-small">{dealLine(code)}</p>
          </>
        ) : (
          <button type="button" className="ac-btn ac-btn--small" onClick={() => void take()}>
            Get this deal
          </button>
        )}
        {note ? <Notice tone="bad">{note}</Notice> : null}
      </div>
    </aside>
  );
}

/** Letters in the longest word of a drop's name, so the name can shrink before a word has to break. */
export function longestWord(name: string): number {
  return Math.max(1, ...name.split(/\s+/).map((w) => w.length));
}

/** A drop that cannot be claimed still leads somewhere. */
function Elsewhere(): ReactElement {
  return (
    <Link className="drop-key drop-key--quiet" href="/">
      See what&apos;s on
    </Link>
  );
}

// A tap is good once, so it is handed in once: an effect that runs twice for one arrival (React's
// development double run, or a remount) gets the same answer instead of spending the tap and then
// being refused. Keyed by the proof itself, and kept only for this page load.
const handed = new Map<string, ReturnType<typeof api<{ hold: string }>>>();
function handIn(code: string, tap: Record<string, string>): ReturnType<typeof api<{ hold: string }>> {
  const key = `${code}?${JSON.stringify(tap)}`;
  const had = handed.get(key);
  if (had) return had;
  const sent = api<{ hold: string }>('POST', `/api/v1/drops/${encodeURIComponent(code)}/tap`, tap);
  handed.set(key, sent);
  // An answer that never reached a decision is forgotten, so the same tap can be handed in again.
  void sent.then((res) => {
    if (!tapSettled(res)) handed.delete(key);
  });
  return sent;
}

/**
 * Whether the server decided on a tap: it took it, or refused it for good. A lost connection, a rate
 * limit or a server error decided nothing, so the tap is still unused and stays in the address for a
 * reload to send again.
 */
export function tapSettled(res: { readonly ok: boolean; readonly status: number }): boolean {
  return res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408);
}

export function DropRoom(): ReactElement {
  const { player } = usePlayer();
  const { code } = useParams<{ code: string }>();
  // Wait until we know who is looking, so a signed-in player never sees the signed-out page flash by.
  // The hold this browser has for the drop: undefined until the address has been read and any tap handed in.
  const [hold, setHold] = useState<string | null | undefined>(undefined);
  const [note, setNote] = useState('');
  useEffect(() => {
    let active = true;
    const came = arrival(window.location.search);
    const path = `/d/${encodeURIComponent(code)}`;
    const tapped = came.tap ? handIn(code, came.tap) : Promise.resolve(null);
    void tapped.then((res) => {
      if (!active) return;
      // Arrived with no proof: the hold from before, if the address has one.
      if (!res) return setHold(came.hold);
      // Once the server has decided, the proof is spent either way, so it leaves the address: a reload or
      // a shared link never sends it twice. An answer that decided nothing leaves it there to try again.
      if (tapSettled(res)) window.history.replaceState(null, '', res.ok && res.data ? `${path}?h=${res.data.hold}` : path);
      if (!res.ok) setNote(tapSettled(res) ? res.message : `${res.message} Reload to try again.`);
      setHold(res.ok && res.data ? res.data.hold : null);
    });
    return () => {
      active = false;
    };
  }, [code]);
  const loaded = useApi<drops.DropView>(player === undefined || hold === undefined ? null : `/api/v1/drops/${encodeURIComponent(code)}${hold ? `?h=${encodeURIComponent(hold)}` : ''}`);
  const [claimed, setClaimed] = useState<drops.DropClaimResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const drop = claimed?.drop ?? loaded.data ?? null;

  const claim = async (): Promise<void> => {
    setBusy(true);
    const res = await api<drops.DropClaimResponse>('POST', `/api/v1/drops/${encodeURIComponent(code)}/claim`, hold ? { hold } : {});
    setBusy(false);
    if (res.ok && res.data) {
      setNote('');
      setClaimed(res.data);
      return;
    }
    setNote(res.message);
    loaded.reload();
  };

  const status = drop ? claimStatus(drop) : null;
  return (
    <div className="ac-room drop" style={roomStyle('drop')}>
      <title>{`${drop?.name ?? 'Drop'} · Afterclass`}</title>
      <Gate loading={player === undefined || hold === undefined || loaded.data === undefined} error={loaded.status === 404 ? '' : loaded.error}>
        {!drop || !status ? (
          <section className="drop-stage" data-state="none">
            <div className="drop-plinth" aria-hidden="true">
              <span className="drop-missing">?</span>
            </div>
            <h1 className="drop-name">Not a drop</h1>
            <p className="drop-line">Scan the sticker again.</p>
            <Elsewhere />
          </section>
        ) : (
          <>
            <section className="drop-stage" data-state={drop.mine ? 'mine' : drop.state}>
              <p className="drop-stamp">
                {stamp(drop.startsAt)}
                {drop.claimed > 0 ? <span>{claimedCount(drop.claimed)}</span> : null}
              </p>
              <div className="drop-plinth">
                <div className="drop-item">
                  <ItemArt art={drop.item.art} label={drop.item.name} />
                </div>
                {drop.mine ? (
                  <span className="drop-yours" data-rare={drop.mine.rare} aria-hidden="true">
                    {drop.mine.rare ? 'Rare' : 'Yours'}
                  </span>
                ) : null}
              </div>
              <h1 className="drop-name" style={{ '--longest': longestWord(drop.name) } as CSSProperties}>
                {drop.name}
              </h1>
              <p className="drop-line">
                {drop.item.name} · {drop.place}
              </p>
              {drop.rare && !drop.mine && drop.state === 'live' ? (
                <p className="drop-rare">
                  <span className="drop-rare-item">
                    <ItemArt art={drop.rare.item.art} label={drop.rare.item.name} />
                  </span>
                  {rareLine(drop.rare.oneIn)}
                </p>
              ) : null}
              {drop.set ? <SetRow set={drop.set} /> : null}
              <p className="drop-status" role="status">
                {claimed?.setDone ? 'That was the last one. The set is in your locker.' : status.line}
              </p>
              {note ? <Notice tone="bad">{note}</Notice> : null}
              {status.action === 'claim' ? (
                <button type="button" className="drop-key" disabled={busy} onClick={() => void claim()}>
                  Claim
                </button>
              ) : null}
              {status.action === 'signin' ? <SignInLink className="drop-key" /> : null}
              {drop.mine ? (
                <Link className="drop-key" href="/locker">
                  Open locker
                </Link>
              ) : null}
              {!drop.mine && status.action === null ? <Elsewhere /> : null}
            </section>
            {drop.coupon ? <Offer coupon={drop.coupon} /> : null}
          </>
        )}
      </Gate>
    </div>
  );
}
