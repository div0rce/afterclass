'use client';

// apps/web — the homepage "what next" card (ADR-0021). The server decides (POST /api/v1/next) and the
// page shows its one card: play Quad, what changed on your territory, or a labelled sponsor line.
// NO_ACTION shows nothing at all: no card, no placeholder, no prompt. Following the card tells the
// server once (POST /api/v1/next/:id/acted), so the decision gets its outcome. For a player in Quad
// Pulse's arm (ADR-0022) the territory card lists where it changed, each with a link that opens the
// canvas on that region. An offer (ADR-0023) is Afterclass+ or the store: a plain line and a link to its
// page, which shows the price and asks for 18+ itself. No price, count or deadline on the card.
//
// It is drawn as one band, the daily game's neighbor: the player's own character says the line, with a
// small picture of it in the bubble, and the whole band is the key. A sponsor's line is the exception:
// it keeps its labelled ticket, so it never reads as the player's own words.
import './next-card.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';
import { Face, type Over } from './character';
import { gameCover } from './game-cover';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { ROOMS } from './rooms';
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

// ---- The pictures in the bubble -----------------------------------------------------------------------

/** Colors other players paint in. Which color is whose is not known, so none stands for anyone. */
const RIVALS = ['#2450a4', '#ffd635', '#00a368', '#51e9f4', '#811e9f', '#ffa800'];
/** The order a patch is taken in: from one corner across, the way a neighbor's picture spreads. */
const TAKEN = [2, 1, 5, 4, 8, 0, 7, 3, 6];

/** Nine squares of yours, `n` of them somebody else's color now: the true number while it is under nine. */
function Patch({ n, label }: { readonly n: number; readonly label?: string }): ReactElement {
  const taken = TAKEN.slice(0, Math.min(n, TAKEN.length - 1));
  return (
    <svg className="ac-whatnext-patch" viewBox="0 0 3 3" shapeRendering="crispEdges" focusable="false" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <rect width="3" height="3" fill="var(--note)" />
      {taken.map((at, i) => (
        <rect key={at} x={at % 3} y={Math.floor(at / 3)} width="1" height="1" fill={RIVALS[i % RIVALS.length]} />
      ))}
    </svg>
  );
}

/** Today's pixel: the empty square it belongs in, and the pixel that is still not there. */
function Missing(): ReactElement {
  return (
    <span className="ac-whatnext-hole" role="img" aria-label="An empty square on Quad.">
      <span className="ac-whatnext-pixel" />
    </span>
  );
}

/** Faces laid over the player's own: asking for a pixel, and robbed of some. */
export const ASKING: Over = { eyes: 9, brows: 6, mouth: 3 };
export const ROBBED: Over = { brows: 7, mouth: 10 };

/**
 * The band: the player's character at the near end, what they say, and the key. With `href` the band is
 * one link from end to end, and the character is back to their own face while it is pressed.
 */
function Band({
  look,
  over,
  picture,
  href,
  go,
  children,
}: {
  readonly look: string;
  readonly over?: Over;
  readonly picture: ReactNode;
  readonly href?: string;
  readonly go?: string;
  readonly children: ReactNode;
}): ReactElement {
  const inside = (
    <>
      <span className="ac-whatnext-you" aria-hidden="true">
        <Face look={look} {...(over ? { over } : {})} className="ac-whatnext-face" />
        {over && href ? <Face look={look} className="ac-whatnext-face ac-whatnext-glad" /> : null}
      </span>
      <span className="ac-whatnext-say">
        {picture}
        <span className="ac-whatnext-text">{children}</span>
      </span>
      {go ? <span className="ac-whatnext-go">{go}</span> : null}
    </>
  );
  return href ? (
    <a className="ac-whatnext-band" href={href}>
      {inside}
    </a>
  ) : (
    <div className="ac-whatnext-band">{inside}</div>
  );
}

/** Quad Pulse: each region where your cells changed, why it is listed, and a link straight to it. */
function PulseList({ pulse, quadUrl, now }: { readonly pulse: platform.PulseCard; readonly quadUrl: string; readonly now: number }): ReactElement {
  return (
    <div className="ac-whatnext-places">
      <ol className="ac-pulse" aria-label="Where it changed">
        {pulse.regions.map((r) => (
          <li key={`${r.x},${r.y}`}>
            <a className="ac-pulse-go" href={jumpHref(quadUrl, r)}>
              <Patch n={r.cells} />
              <span className="ac-pulse-where">
                Near ({r.x + Math.floor(r.w / 2)}, {r.y + Math.floor(r.h / 2)})
              </span>
              {/* Each fact stays on one line with its dot; a narrow screen wraps between them, never inside one. */}
              <span className="ac-pulse-why">
                <span>{plural(r.cells, 'pixel')} ·</span> <span>{plural(r.painters, 'painter')} ·</span> <span>{ago(r.latestAt, now)}</span>
              </span>
              <span className="ac-pulse-jump" aria-hidden="true">
                Go
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p className="ac-pulse-note">
        {pulse.more > 0 ? `And ${plural(pulse.more, 'more pixel')} elsewhere. ` : ''}Most of your pixels first, then most painters, then newest.
      </p>
    </div>
  );
}

/** The card for a decision the server already made. Null (NO_ACTION, or no Quad link to send to) renders nothing. */
export function NextCardView({
  card,
  quadUrl,
  quadOnTop = false,
  look,
  now,
  arriving = false,
  onAct,
}: {
  readonly card: platform.NextCard | null;
  readonly quadUrl: string | null;
  /** Quad is the game on the stage right under the card, so the line need not name it. */
  readonly quadOnTop?: boolean;
  /** The player's own character, who says the line. */
  readonly look: string;
  readonly now: number;
  /** It came after the page did: it opens its own room instead of pushing the games down at once. */
  readonly arriving?: boolean;
  readonly onAct?: () => void;
}): ReactElement | null {
  if (!card) return null;
  // Any link inside the card counts as following it, the sponsor's included.
  const acted = (e: { type: string; button: number; target: EventTarget | null }): void => {
    if (onAct && followsLink(e)) onAct();
  };
  const shell = { 'data-arriving': arriving || undefined, onClickCapture: acted, onAuxClickCapture: acted } as const;
  if (card.kind === 'sponsor_offer') {
    return (
      // Which sponsor it is changes from visit to visit, so the look check leaves it out.
      <div className="ac-whatnext ac-whatnext--slot" data-look="live" {...shell}>
        <SlotLineView line={{ kind: 'sponsor', id: card.id, sponsor: card.sponsor, text: card.text, href: card.href }} />
      </div>
    );
  }
  if (card.kind === 'plus_offer' || card.kind === 'store_offer') {
    const { label, color, icon, href } = card.kind === 'plus_offer' ? ROOMS.plus : { ...ROOMS.store, label: 'The store' };
    return (
      <aside className="ac-whatnext ac-whatnext--offer" style={{ '--note': color } as CSSProperties} aria-label="What next" {...shell}>
        <div className="ac-whatnext-in">
          <Band look={look} href={href} go="See it" picture={<Sprite name={icon} size={27} />}>
            <strong>{label}</strong> is open.
          </Band>
          <p className="ac-whatnext-note">For 18 or older. Everything free stays free.</p>
        </div>
      </aside>
    );
  }
  if (card.kind === 'play_game') {
    const cover = gameCover(card.game, card.name);
    // The daily game has a room and no cover.
    const room = card.game === 'daily' ? ROOMS.daily : ROOMS.games;
    return (
      <aside className="ac-whatnext ac-whatnext--game" style={{ '--note': cover?.color ?? room.color } as CSSProperties} aria-label="What next" {...shell}>
        <div className="ac-whatnext-in">
          <Band look={look} href={card.href} go="Play" picture={cover ? <span className="ac-whatnext-cover" aria-hidden="true">{cover.art}</span> : <Sprite name={room.icon} size={27} />}>
            <span className="ac-whatnext-name">{card.name}</span> {card.line}
          </Band>
        </div>
      </aside>
    );
  }
  if (!quadUrl) return null;
  if (card.kind === 'play_quad') {
    return (
      <aside className="ac-whatnext" aria-label="What next" {...shell}>
        <div className="ac-whatnext-in">
          <Band look={look} over={ASKING} href={quadUrl} go="Place" picture={<Missing />}>
            {quadOnTop ? 'No pixel today?' : 'No Quad today?'}
          </Band>
        </div>
      </aside>
    );
  }
  if (card.kind !== 'territory') return null;
  const pulse = card.pulse && card.pulse.regions.length > 0 ? card.pulse : null;
  return (
    <aside className={pulse ? 'ac-whatnext ac-whatnext--pulse' : 'ac-whatnext'} aria-label="What next" {...shell}>
      <div className="ac-whatnext-in">
        {/* With places to go to, each place is a link of its own and the line is only a line. */}
        <Band look={look} over={ROBBED} picture={<Patch n={card.cells} label="Your Quad pixels, painted over." />} {...(pulse ? {} : { href: quadUrl, go: 'Fix it' })}>
          We lost <strong>{card.cells === 1 ? 'a pixel' : plural(card.cells, 'pixel')}.</strong>
        </Band>
        {pulse ? <PulseList pulse={pulse} quadUrl={quadUrl} now={now} /> : null}
      </div>
    </aside>
  );
}

/** A card the server chose, and the player it chose it for. */
interface Got {
  readonly who: string;
  readonly res: platform.NextResponse;
  readonly at: number;
  readonly arriving: boolean;
}

/** The last card, kept while the app is open: the page comes back with it standing instead of opening again. */
let kept: Got | null = null;

/**
 * Asks the server for this visit's card once a player is signed in; shows nothing while it loads the
 * first time, when signed out, or for NO_ACTION. The answer belongs to the player it was asked for:
 * signing out, or in as someone else, drops it.
 */
export function NextCard({ quadUrl, quadOnTop = false, slotShown = false }: { readonly quadUrl: string | null; readonly quadOnTop?: boolean; readonly slotShown?: boolean }): ReactElement | null {
  const player = usePlayer().player;
  const who = player ? `${player.university.slug}:${player.card.handle}` : null;
  const asked = useRef<Asked | null>(null);
  // Only an answer in this tab sets `kept`, so the first page drawn starts with nothing, as the server's did.
  const [got, setGot] = useState<Got | null>(() => kept && { ...kept, arriving: false });
  useEffect(() => {
    if (!who) {
      asked.current = null;
      kept = null;
      return;
    }
    let active = true;
    asked.current = askFor(asked.current, who, () =>
      api<platform.NextResponse>('POST', '/api/v1/next', { quad: quadUrl !== null, slot: slotShown, games: true }).then((res) => (res.ok ? res.data : null)),
    );
    void asked.current.answer.then((res) => {
      if (!active || !res) return;
      // It opens only where nothing of this player's stood before it.
      kept = { who, res, at: Date.now(), arriving: kept?.who !== who || !kept.res.card };
      setGot(kept);
    });
    return () => {
      active = false;
    };
  }, [who, quadUrl, slotShown]);
  if (!player || !got || got.who !== who) return null;
  const { decisionId, card } = got.res;
  return <NextCardView card={card} quadUrl={quadUrl} quadOnTop={quadOnTop} look={player.card.look} now={got.at} arriving={got.arriving} onAct={() => reportActed(decisionId)} />;
}
