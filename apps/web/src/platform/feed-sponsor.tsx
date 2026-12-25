'use client';

// apps/web — a sponsored card in the feed (docs/FEED.md §11, docs/SPONSORS.md §11). It sits only in
// the feed's fixed sponsor slots and is drawn so it can never pass for a card of the game: the shop's own
// shopfront (shop-art.tsx) in a dashed frame, a "Sponsored" sticker on the scene and "Presented by <shop>" under
// it (SPONSOR-INV-1). The scene is the shop's counter: its drop's item stands on it when the shop has
// a drop open, and its coupon is the ticket the keeper holds out. The way out goes through our counter.
import './feed-sponsor.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import type { feed, platform } from '@quad/core';
import { api } from './api';
import { Card } from './feed-card';
import { ItemArt } from './pixels';
import { ShopScene } from './shop-art';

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
          {/* The shop's own look. Its logo is a file on Afterclass itself (docs/SPONSORS.md §3): no third party sees who looked. */}
          <ShopScene className="fd-board" name={card.sponsor} look={card.look.logo || !card.image ? card.look : { ...card.look, logo: card.image }} />
          <span className="fd-tag fsp-tag">Sponsored</span>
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
