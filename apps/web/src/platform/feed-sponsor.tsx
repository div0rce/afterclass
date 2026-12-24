'use client';

// apps/web — a sponsored card in the feed (docs/FEED.md §11, docs/SPONSORS.md §11). It sits only in
// the feed's fixed sponsor slots and is drawn so it can never pass for a card of the game: a paper
// shopfront with a dashed frame, a "Sponsored" sticker on the scene and "Presented by <shop>" under
// it (SPONSOR-INV-1). The scene is the shop's counter: its drop's item stands on it when the shop has
// a drop open, and its coupon is the ticket the keeper holds out. The way out goes through our counter.
import './feed-sponsor.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import type { feed, platform } from '@quad/core';
import { api } from './api';
import { Card } from './feed-card';
import { ItemArt } from './pixels';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const AWNING = '#ff7a1a';
const W = 400;
const H = 440;
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** "Show it at the counter by Jan 30", or that it has been used. */
export function codeLine(code: Pick<platform.PlayerCoupon, 'redeemBy' | 'redeemedAt'>): string {
  return code.redeemedAt ? 'This code has been used.' : `Show it at the counter by ${DAY.format(new Date(code.redeemBy))}`;
}

/** How many letters the backdrop must fit on one line: the name's longest word, never fewer than 4. */
export const wordSpan = (name: string): number => Math.max(4, ...name.split(/\s+/).map((w) => w.length));

/** Where the shop's drop is waiting, in the fewest words. */
export const dropLine = (drop: NonNullable<feed.SponsoredCard['drop']>): string => `${drop.item?.name ?? drop.name} is waiting at ${drop.place}`;

/** Tell the server the card was looked at. `keepalive` lets it finish when a tap leaves the page. */
function seen(id: string): void {
  void fetch(`/api/v1/feed/sponsor/${encodeURIComponent(id)}/seen`, { method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined);
}

/** The shopfront: an awning, the keeper behind an ink counter, lit from the upper left like every feed scene. */
function Shopfront(): ReactElement {
  const stripes = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <svg className="fd-board" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" focusable="false" aria-hidden="true">
      {/* The window behind the counter, one shade off the wall. */}
      <rect x="36" y="150" width="328" height="200" fill="var(--fd-far)" />
      <rect x="28" y="140" width="16" height={H} fill={INK} />
      <rect x="356" y="140" width="16" height={H} fill={INK} />
      {/* The awning and its shadow on the window. */}
      <rect x="20" y="156" width="372" height="18" fill={INK} opacity="0.3" />
      {stripes.map((i) => (
        <path key={i} d={`M${8 + i * 48} 84H${56 + i * 48}V146Q${32 + i * 48} 172 ${8 + i * 48} 146Z`} fill={i % 2 === 0 ? AWNING : PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      ))}
      <rect x="4" y="72" width="392" height="16" rx="4" fill={INK} />
      {/* The keeper. */}
      <g transform="translate(200 288)">
        <g className="fd-a-bob">
          <circle r="54" fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d={`M-54 0V${H}H54V0`} fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d="M-52 0H52" stroke={PAPER} strokeWidth="6" />
          <path d={`M-54 44H54V${H}H-54Z`} fill={AWNING} stroke={INK} strokeWidth="4" />
          <circle cx="-19" cy="-7" r="14" fill="#fff" />
          <circle cx="19" cy="-7" r="14" fill="#fff" />
          <circle cx="-16" cy="-5" r="7" fill={INK} />
          <circle cx="22" cy="-5" r="7" fill={INK} />
          <path d="M-16 20Q0 38 16 20" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>
      {/* The counter, with the light on its top edge. */}
      <rect x="0" y="356" width={W} height={H} fill={INK} />
      <rect x="0" y="348" width={W} height="12" fill={PAPER} stroke={INK} strokeWidth="4" />
    </svg>
  );
}

/** The coupon as the ticket on the counter: the offer, and once claimed the code printed on it. */
function Ticket({ offer, code }: { readonly offer: string; readonly code: platform.PlayerCoupon | null }): ReactElement {
  return (
    <div className="fsp-ticket" data-claimed={code ? '' : undefined}>
      {code ? <code className="fsp-code">{code.code}</code> : <span className="fsp-offer">{offer}</span>}
    </div>
  );
}

export function Sponsored({ card }: { readonly card: feed.SponsoredCard }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const [code, setCode] = useState<platform.PlayerCoupon | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  // Shown means half the card on screen for a second, the same bar as every card below the line.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sent = false;
    let half = false;
    // A second on screen in a page the reader can see: a hidden tab stops the count, and coming back starts it again.
    const count = (): void => {
      clearTimeout(timer);
      if (sent || !half || document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        sent = true;
        seen(card.id);
        watch.disconnect();
        document.removeEventListener('visibilitychange', count);
      }, 1000);
    };
    const watch = new IntersectionObserver((entries) => {
      // The threshold only says when to be told; the ratio says whether half the card is on screen.
      half = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5);
      count();
    }, { threshold: 0.5 });
    watch.observe(el);
    document.addEventListener('visibilitychange', count);
    return () => {
      watch.disconnect();
      document.removeEventListener('visibilitychange', count);
      clearTimeout(timer);
    };
  }, [card.id]);

  const claim = (): void => {
    if (!card.coupon) return;
    setBusy(true);
    setNote('');
    void api<platform.PlayerCoupon>('POST', `/api/v1/slots/coupon/${encodeURIComponent(card.coupon.placementId)}`, {}).then((res) => {
      setBusy(false);
      if (res.ok && res.data) setCode(res.data);
      else setNote(res.message);
    });
  };

  const visit = (
    <a className="fd-key" href={card.href} rel="sponsored noopener noreferrer" target="_blank">
      Visit<span className="ac-sr"> {card.sponsor} (opens their site)</span>
    </a>
  );
  return (
    <Card
      cardRef={ref}
      room="feed"
      kind="sponsor"
      sceneRead
      aria-label={`Sponsored: presented by ${card.sponsor}`}
      scene={
        <div className="fsp-scene">
          {/* The shop's name as the backdrop. A name is as long as the shop wrote it, so its size follows its longest word. */}
          <span className="fsp-word" aria-hidden="true" style={{ '--fsp-n': wordSpan(card.sponsor) } as CSSProperties}>
            {card.sponsor}
          </span>
          <Shopfront />
          <span className="fd-tag fsp-tag">Sponsored</span>
          {/* A file on Afterclass itself (docs/SPONSORS.md §3): no third party sees who looked. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {card.image ? <img className="fsp-logo" src={card.image} alt="" width={64} height={64} /> : null}
          {card.drop?.item ? (
            <span className="fsp-item fd-a-bob">
              <ItemArt art={card.drop.item.art} label={card.drop.item.name} />
            </span>
          ) : null}
          {card.coupon ? <Ticket offer={card.coupon.offer} code={code} /> : null}
        </div>
      }
    >
      <p className="fd-sub fsp-by">
        Sponsored · Presented by <strong>{card.sponsor}</strong>
      </p>
      <h2 className="fd-line">{card.text}</h2>
      {code ? <p className="fd-sub">{codeLine(code)}</p> : card.drop ? <p className="fd-sub">{dropLine(card.drop)}</p> : null}
      {note ? (
        <p className="fd-sub" role="status">
          {note}
        </p>
      ) : null}
      {card.coupon && !code ? (
        <button type="button" className="fd-key" disabled={busy} onClick={claim}>
          Get my code
        </button>
      ) : (
        visit
      )}
    </Card>
  );
}
