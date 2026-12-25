'use client';

// apps/web — the homepage "what next" card (ADR-0021). The server decides (POST /api/v1/next) and the
// page shows its one card: play Quad, what changed on your territory, or a labelled sponsor line.
// NO_ACTION shows nothing at all: no card, no placeholder, no prompt. Following the card tells the
// server once (POST /api/v1/next/:id/acted), so the decision gets its outcome. For a player in Quad
// Pulse's arm (ADR-0022) the territory card lists where it changed, each with a link that opens the
// canvas on that region. An offer (ADR-0023) is Afterclass+ or the store: a plain line and a link to its
// page, which shows the price and asks for 18+ itself. No price, count or deadline on the card.
import './next-card.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';
import { usePlayer } from './player';
import { SlotLineView } from './sponsor-line';

/** Tell the server the player followed the card. Survives the page navigating away; a failure is nobody's problem. */
function reportActed(decisionId: string): void {
  void fetch(`/api/v1/next/${encodeURIComponent(decisionId)}/acted`, {
    method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: '{}',
  }).catch(() => undefined);
}

/**
 * Following a link in the card: a click (plain or modified), or a middle click that opens it in a new
 * tab, which browsers report as `auxclick`. A right click only opens a menu, so it is not following.
 */
export function followsLink(e: { readonly type: string; readonly button: number; readonly target: EventTarget | null }): boolean {
  if (e.type === 'auxclick' && e.button !== 1) return false;
  return Boolean((e.target as Element | null)?.closest?.('a'));
}

/** One request for this player's card. */
export interface Asked {
  readonly who: string;
  readonly answer: Promise<platform.NextResponse | null>;
}

/**
 * Ask once per player: the same player reuses the request already made, so React running the effect
 * twice in development stores one decision, not two; another player asks again.
 */
export function askFor(prev: Asked | null, who: string, ask: () => Promise<platform.NextResponse | null>): Asked {
  return prev?.who === who ? prev : { who, answer: ask() };
}

const cells = (n: number): string => (n === 1 ? '1 of your cells' : `${n.toLocaleString('en-US')} of your cells`);
const plural = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** "just now", "12 minutes ago", "3 hours ago", "2 days ago": how long ago, in plain words. */
export function ago(ms: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${plural(hours, 'hour')} ago` : `${plural(Math.floor(hours / 24), 'day')} ago`;
}

/** The canvas opened on a region: `?at=x,y,w,h`, which the game screen centres on and outlines. */
export function jumpHref(quadUrl: string, r: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }): string {
  const url = new URL('/canvas', quadUrl);
  url.searchParams.set('at', `${r.x},${r.y},${r.w},${r.h}`);
  return url.toString();
}

/** Quad Pulse: each region where your cells changed, why it is listed, and a link straight to it. */
function PulseList({ pulse, quadUrl, now }: { readonly pulse: platform.PulseCard; readonly quadUrl: string; readonly now: number }): ReactElement {
  return (
    <>
      <ol className="ac-pulse" aria-label="Where it changed">
        {pulse.regions.map((r) => (
          <li key={`${r.x},${r.y}`}>
            <a className="ac-pulse-go" href={jumpHref(quadUrl, r)}>
              <span className="ac-pulse-where">
                Near ({r.x + Math.floor(r.w / 2)}, {r.y + Math.floor(r.h / 2)})
              </span>
              {/* Each fact stays on one line; a narrow screen wraps between them, never inside one. */}
              <span className="ac-pulse-why">
                <span>{plural(r.cells, 'cell')}</span> · <span>{plural(r.painters, 'painter')}</span> · <span>{ago(r.latestAt, now)}</span>
              </span>
              <span className="ac-pulse-jump" aria-hidden="true">
                Jump
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p className="ac-pulse-note">
        {pulse.more > 0 ? `And ${plural(pulse.more, 'more cell')} elsewhere. ` : ''}Most of your cells first, then most painters, then newest.
      </p>
    </>
  );
}

/** The card for a decision the server already made. Null (NO_ACTION, or no Quad link to send to) renders nothing. */
export function NextCardView({ card, quadUrl, now, onAct }: { readonly card: platform.NextCard | null; readonly quadUrl: string | null; readonly now: number; readonly onAct?: () => void }): ReactElement | null {
  if (!card) return null;
  // Any link inside the card counts as following it, the sponsor's included.
  const acted = (e: { type: string; button: number; target: EventTarget | null }): void => {
    if (onAct && followsLink(e)) onAct();
  };
  if (card.kind === 'sponsor_offer') {
    return (
      <div className="ac-whatnext ac-whatnext--slot" data-look="live" onClickCapture={acted} onAuxClickCapture={acted}>
        <SlotLineView line={{ kind: 'sponsor', id: card.id, sponsor: card.sponsor, text: card.text, href: card.href }} />
      </div>
    );
  }
  if (card.kind === 'plus_offer' || card.kind === 'store_offer') {
    const plus = card.kind === 'plus_offer';
    return (
      <aside className="ac-whatnext ac-whatnext--offer" data-look="live" aria-label="What next" onClickCapture={acted} onAuxClickCapture={acted}>
        <p className="ac-whatnext-text">
          {plus ? (
            <>
              <strong>Afterclass+</strong> is open.
            </>
          ) : (
            <>
              <strong>The store</strong> is open.
            </>
          )}
          <small className="ac-whatnext-note">For 18 or older. Everything free stays free.</small>
        </p>
        <a className="ac-whatnext-go" href={plus ? '/plus' : '/store'}>
          {plus ? 'See Afterclass+' : 'See the store'}
        </a>
      </aside>
    );
  }
  if (!quadUrl) return null;
  const territory = card.kind === 'territory';
  const pulse = territory && card.pulse && card.pulse.regions.length > 0 ? card.pulse : null;
  return (
    <aside className={pulse ? 'ac-whatnext ac-whatnext--pulse' : 'ac-whatnext'} data-look="live" aria-label="What next" onClickCapture={acted} onAuxClickCapture={acted}>
      <p className="ac-whatnext-text">
        {territory ? (
          <>
            <strong>{cells(card.cells)}</strong> on Quad {card.cells === 1 ? 'was' : 'were'} painted over since you last looked.
          </>
        ) : (
          <>You haven&apos;t placed a pixel on Quad today.</>
        )}
      </p>
      {pulse ? (
        <PulseList pulse={pulse} quadUrl={quadUrl} now={now} />
      ) : (
        <a className="ac-whatnext-go" href={quadUrl}>
          {territory ? 'See the canvas' : 'Play Quad'}
        </a>
      )}
    </aside>
  );
}

/**
 * Asks the server for this visit's card once a player is signed in; shows nothing while it loads, when
 * signed out, or for NO_ACTION. The answer belongs to the player it was asked for: signing out, or in as
 * someone else, drops it.
 */
export function NextCard({ quadUrl, slotShown = false }: { readonly quadUrl: string | null; readonly slotShown?: boolean }): ReactElement | null {
  const player = usePlayer().player;
  const who = player ? `${player.university.slug}:${player.card.handle}` : null;
  const asked = useRef<Asked | null>(null);
  const [got, setGot] = useState<{ readonly who: string; readonly res: platform.NextResponse; readonly at: number } | null>(null);
  useEffect(() => {
    if (!who) {
      asked.current = null;
      return;
    }
    let active = true;
    asked.current = askFor(asked.current, who, () =>
      api<platform.NextResponse>('POST', '/api/v1/next', { quad: quadUrl !== null, slot: slotShown }).then((res) => (res.ok ? res.data : null)),
    );
    void asked.current.answer.then((res) => {
      if (active && res) setGot({ who, res, at: Date.now() });
    });
    return () => {
      active = false;
    };
  }, [who, quadUrl, slotShown]);
  if (!got || got.who !== who) return null;
  const { decisionId } = got.res;
  return <NextCardView card={got.res.card} quadUrl={quadUrl} now={got.at} onAct={() => reportActed(decisionId)} />;
}
