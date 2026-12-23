'use client';

// apps/web — the page a drop's code opens (docs/DROPS.md). Art first (docs/DESIGN.md): the item on a
// plinth, stamped with its date and the server's count of claims, and one key. Signed out, it asks for a sign-in and comes back
// here. A sponsor's offer beside it is labelled as one.
import './drop.css';
import { useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { drops, platform } from '@quad/core';
import { api, useApi } from './api';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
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
export function claimStatus(drop: Pick<drops.DropView, 'state' | 'mine' | 'blocked' | 'startsAt' | 'campus'>): { readonly line: string; readonly action: 'claim' | 'signin' | null } {
  if (drop.mine) return { line: `It's yours. Claimed ${when(drop.mine.claimedAt)}.`, action: null };
  if (drop.state === 'ended') return { line: 'This drop has ended.', action: null };
  if (drop.state === 'upcoming') return { line: `This drop opens ${when(drop.startsAt)}.`, action: null };
  if (drop.blocked === 'other_campus') return { line: `This drop is for ${drop.campus} accounts.`, action: null };
  if (drop.blocked === 'signed_out') return { line: `Sign in with your ${drop.campus} email to claim it.`, action: 'signin' };
  return { line: 'One per account. Free.', action: 'claim' };
}

function Offer({ coupon }: { readonly coupon: NonNullable<drops.DropView['coupon']> }): ReactElement {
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
        <span className="ac-slot-tag">Sponsored</span>
        <p className="drop-offer-by">
          Presented by <strong>{coupon.sponsor}</strong>
        </p>
      </div>
      <div className="drop-offer-body">
        <p className="drop-offer-deal">{coupon.offer}</p>
        {code ? (
          <p className="drop-code">
            <strong>{code.code}</strong>
            <span className="ac-small"> Show it at the counter by {when(code.redeemBy)}.</span>
          </p>
        ) : (
          <button type="button" className="ac-btn ac-btn--small" onClick={() => void take()}>
            Get my code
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

export function DropRoom(): ReactElement {
  const { player } = usePlayer();
  const { code } = useParams<{ code: string }>();
  // Wait until we know who is looking, so a signed-in player never sees the signed-out page flash by.
  const loaded = useApi<drops.DropView>(player === undefined ? null : `/api/v1/drops/${encodeURIComponent(code)}`);
  const [claimed, setClaimed] = useState<drops.DropView | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const drop = claimed ?? loaded.data ?? null;

  const claim = async (): Promise<void> => {
    setBusy(true);
    const res = await api<drops.DropClaimResponse>('POST', `/api/v1/drops/${encodeURIComponent(code)}/claim`, {});
    setBusy(false);
    if (res.ok && res.data) {
      setNote('');
      setClaimed(res.data.drop);
      return;
    }
    setNote(res.message);
    loaded.reload();
  };

  const status = drop ? claimStatus(drop) : null;
  return (
    <div className="ac-room drop" style={roomStyle('drop')}>
      <title>{`${drop?.name ?? 'Drop'} · Afterclass`}</title>
      <Gate loading={player === undefined || loaded.data === undefined} error={loaded.status === 404 ? '' : loaded.error}>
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
                  <span className="drop-yours" aria-hidden="true">
                    Yours
                  </span>
                ) : null}
              </div>
              <h1 className="drop-name" style={{ '--longest': longestWord(drop.name) } as CSSProperties}>
                {drop.name}
              </h1>
              <p className="drop-line">
                {drop.item.name} · {drop.place}
              </p>
              <p className="drop-status" role="status">
                {status.line}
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
