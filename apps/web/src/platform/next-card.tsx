'use client';

// apps/web — the homepage "what next" note (ADR-0021). The server decides (POST /api/v1/next) and the
// page shows its one note: play Quad, what changed on your territory, or a labelled sponsor line.
// NO_ACTION says nothing at all: no note, no placeholder, no prompt. Following the note tells the
// server once (POST /api/v1/next/:id/acted), so the decision gets its outcome. For a player in Quad
// Pulse's arm (ADR-0022) the territory note lists where it changed, each with a link that opens the
// canvas on that region. An offer (ADR-0023) is Afterclass+ or the store: a plain line and a link to its
// page, which shows the price and asks for 18+ itself. No price, count or deadline on the note.
//
// With a game on the arcade's stage the player's own character says it from there (stage-host.tsx,
// ADR-0066), and only what cannot be said from a stage is drawn here: a sponsor's line on its labelled
// ticket, so it never reads as the player's own words, and Quad Pulse's places. With no game on a stage
// the whole note is one band, the daily game's neighbor: the character's face, the line in a bubble,
// and the whole band is the key. on-stage.ts says which it is.
import './next-card.css';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';
import { Face, type Over } from './character';
import { gameCover } from './game-cover';
import { placesOf, stand, type Said, type Stand } from './on-stage';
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
export function Patch({ n, label }: { readonly n: number; readonly label?: string }): ReactElement {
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
export function Missing(): ReactElement {
  return (
    <span className="ac-whatnext-hole" role="img" aria-label="An empty square on Quad.">
      <span className="ac-whatnext-pixel" />
    </span>
  );
}

/** Faces laid over the player's own: asking for a pixel, and robbed of some. */
export const ASKING: Over = { eyes: 9, brows: 6, mouth: 3 };
export const ROBBED: Over = { brows: 7, mouth: 10 };

/** What a note says, in parts: one wording for the band and for the stage. */
export interface Note {
  /** The face laid over the character's own while they say it. */
  readonly over?: Over;
  /** A small picture of it, in the bubble. */
  readonly picture: ReactNode;
  readonly words: ReactNode;
  /** The key's word and where it goes. Quad Pulse has neither: each of its places is a link of its own. */
  readonly go?: string;
  readonly href?: string;
  /** An offer's small line: who it is for. */
  readonly fine?: string;
  /** An offer's room color, or a game's own. */
  readonly color?: string;
  /** A next step in a game: the band is in that game's color, and the line has its name over it. */
  readonly game?: boolean;
  readonly pulse: platform.PulseCard | null;
}

/** The note for a decision the server made. Null: one about Quad, with no Quad to send the player to. */
export function noteOf(card: Said, { quadUrl, quadOnTop = false }: { readonly quadUrl: string | null; /** Quad is the game on the stage, so the line need not name it. */ readonly quadOnTop?: boolean }): Note | null {
  if (card.kind === 'plus_offer' || card.kind === 'store_offer') {
    const { label, color, icon, href } = card.kind === 'plus_offer' ? ROOMS.plus : { ...ROOMS.store, label: 'The store' };
    return {
      picture: <Sprite name={icon} size={27} />,
      words: (
        <>
          <strong>{label}</strong> is open.
        </>
      ),
      go: 'See it',
      href,
      fine: 'For 18 or older. Everything free stays free.',
      color,
      pulse: null,
    };
  }
  if (card.kind === 'play_game') {
    const cover = gameCover(card.game, card.name);
    // The daily game has a room and no cover.
    const room = card.game === 'daily' ? ROOMS.daily : ROOMS.games;
    return {
      picture: cover ? (
        <span className="ac-whatnext-cover" aria-hidden="true">
          {cover.art}
        </span>
      ) : (
        <Sprite name={room.icon} size={27} />
      ),
      words: (
        <>
          <span className="ac-whatnext-name">{card.name}</span> {card.line}
        </>
      ),
      go: 'Play',
      href: card.href,
      color: cover?.color ?? room.color,
      game: true,
      pulse: null,
    };
  }
  if (!quadUrl) return null;
  if (card.kind === 'play_quad') {
    return { over: ASKING, picture: <Missing />, words: quadOnTop ? 'No pixel today?' : 'No Quad today?', go: 'Place', href: quadUrl, pulse: null };
  }
  if (card.kind !== 'territory') return null;
  const pulse = placesOf(card);
  return {
    over: ROBBED,
    picture: <Patch n={card.cells} label="Your Quad pixels, painted over." />,
    words: (
      <>
        We lost <strong>{card.cells === 1 ? 'a pixel' : plural(card.cells, 'pixel')}.</strong>
      </>
    ),
    // With places to go to, each place is a link of its own and the line is only a line.
    ...(pulse ? {} : { go: 'Fix it', href: quadUrl }),
    pulse,
  };
}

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
export function PulseList({ pulse, quadUrl, now }: { readonly pulse: platform.PulseCard; readonly quadUrl: string; readonly now: number }): ReactElement {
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

/** Any link inside counts as following the note, the sponsor's included. */
function follows(onAct: (() => void) | undefined) {
  const acted = (e: { type: string; button: number; target: EventTarget | null }): void => {
    if (onAct && followsLink(e)) onAct();
  };
  return { onClickCapture: acted, onAuxClickCapture: acted } as const;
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
  const shell = { 'data-arriving': arriving || undefined, ...follows(onAct) } as const;
  if (card.kind === 'sponsor_offer') {
    return (
      // Which sponsor it is changes from visit to visit, so the look check leaves it out.
      <div className="ac-whatnext ac-whatnext--slot" data-look="live" {...shell}>
        <SlotLineView line={{ kind: 'sponsor', id: card.id, sponsor: card.sponsor, text: card.text, href: card.href }} />
      </div>
    );
  }
  const note = noteOf(card, { quadUrl, quadOnTop });
  if (!note) return null;
  const { over, picture, words, go, href, fine, color, game, pulse } = note;
  return (
    <aside
      className={fine ? 'ac-whatnext ac-whatnext--offer' : game ? 'ac-whatnext ac-whatnext--game' : pulse ? 'ac-whatnext ac-whatnext--pulse' : 'ac-whatnext'}
      {...(color ? { style: { '--note': color } as CSSProperties } : {})}
      aria-label="What next"
      {...shell}
    >
      <div className="ac-whatnext-in">
        <Band look={look} picture={picture} {...(over ? { over } : {})} {...(href ? { href } : {})} {...(go ? { go } : {})}>
          {words}
        </Band>
        {fine ? <p className="ac-whatnext-note">{fine}</p> : null}
        {pulse && quadUrl ? <PulseList pulse={pulse} quadUrl={quadUrl} now={now} /> : null}
      </div>
    </aside>
  );
}

/**
 * Quad Pulse's places with nobody saying the line over them: the character says it from the stage, and
 * the places stand by it. `where` is which of its two spots this one is: in the stage's column, under the
 * game (`lead`), or in a row of its own across a laptop's page (`page`). arcade.css shows one of them.
 */
export function PlacesBand({
  pulse,
  quadUrl,
  now,
  where,
  arriving = false,
  onAct,
}: {
  readonly pulse: platform.PulseCard;
  readonly quadUrl: string;
  readonly now: number;
  readonly where: 'lead' | 'page';
  readonly arriving?: boolean;
  readonly onAct?: () => void;
}): ReactElement {
  return (
    <div className="ac-whatnext ac-whatnext--pulse ac-whatnext--list" data-where={where} data-arriving={arriving || undefined} {...follows(onAct)}>
      <div className="ac-whatnext-in">
        <PulseList pulse={pulse} quadUrl={quadUrl} now={now} />
      </div>
    </div>
  );
}

// ---- Asking the server, once, for the whole page ---------------------------------------------------------

/** A card the server chose, and the player it chose it for. */
interface Got {
  readonly who: string;
  readonly res: platform.NextResponse;
  readonly at: number;
  readonly arriving: boolean;
}

/** The last card, kept while the app is open: the page comes back with it standing instead of opening again. */
let kept: Got | null = null;

/** This visit's note and where it is shown, for every piece of the page that draws a part of it. */
export interface Next {
  readonly stand: Stand;
  /** The server's note as it came, a sponsor's line included. */
  readonly card: platform.NextCard | null;
  /** The player's own character, once they are known. */
  readonly look: string | null;
  readonly quadUrl: string | null;
  readonly quadOnTop: boolean;
  /** When the note was answered: what "3 minutes ago" is counted from. */
  readonly now: number;
  /** It came after the page did. */
  readonly arriving: boolean;
  /** The player followed it. */
  readonly act: () => void;
}

const NextContext = createContext<Next>({ stand: { figure: null, says: null, off: null }, card: null, look: null, quadUrl: null, quadOnTop: false, now: 0, arriving: false, act: () => undefined });

export function useNext(): Next {
  return useContext(NextContext);
}

/**
 * Asks the server for this visit's note once a player is signed in, and hands it to the stage and to what
 * stands off it. Nothing is said while it loads the first time, when signed out, or for NO_ACTION. The
 * answer belongs to the player it was asked for: signing out, or in as someone else, drops it.
 */
export function NextProvider({
  quadUrl,
  quadOnTop = false,
  stage = false,
  hint = false,
  children,
}: {
  readonly quadUrl: string | null;
  readonly quadOnTop?: boolean;
  /** A game is on the stage, with the game slot's line under it. */
  readonly stage?: boolean;
  /** The request came with a session (on-stage.ts). */
  readonly hint?: boolean;
  readonly children: ReactNode;
}): ReactElement {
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
      // The game slot's line stands under the stage, so the note never repeats it. `games`: this page can say a next step in a game.
      api<platform.NextResponse>('POST', '/api/v1/next', { quad: quadUrl !== null, slot: stage, games: true }).then((res) => (res.ok ? res.data : null)),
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
  }, [who, quadUrl, stage]);
  const mine = player && got && got.who === who ? got : null;
  const look = player?.card.look ?? null;
  const next = useMemo((): Next => {
    const card = mine?.res.card ?? null;
    const decisionId = mine?.res.decisionId;
    return {
      stand: stand({ stage, who: player ? 'in' : player === null ? 'out' : 'loading', hint, card, quad: quadUrl !== null }),
      card,
      look,
      quadUrl,
      quadOnTop,
      now: mine?.at ?? 0,
      arriving: mine?.arriving ?? false,
      act: () => (decisionId ? reportActed(decisionId) : undefined),
    };
  }, [mine, player, look, stage, hint, quadUrl, quadOnTop]);
  return <NextContext.Provider value={next}>{children}</NextContext.Provider>;
}

/**
 * What stands off the stage, over the games: a sponsor's ticket, the whole band where there is no stage,
 * or Quad Pulse's places in their row across a laptop's page.
 */
export function NextCard(): ReactElement | null {
  const { stand, card, look, quadUrl, quadOnTop, now, arriving, act } = useNext();
  if (!look) return null;
  if (stand.off === 'places') {
    const pulse = placesOf(card);
    return pulse && quadUrl ? <PlacesBand pulse={pulse} quadUrl={quadUrl} now={now} where="page" arriving={arriving} onAct={act} /> : null;
  }
  if (stand.off !== 'ticket' && stand.off !== 'band') return null;
  return <NextCardView card={card} quadUrl={quadUrl} quadOnTop={quadOnTop} look={look} now={now} arriving={arriving} onAct={act} />;
}

/** Quad Pulse's places in the stage's own column, under the game: where a phone and a tablet show them. */
export function StagePlaces(): ReactElement | null {
  const { stand, card, quadUrl, now, arriving, act } = useNext();
  const pulse = stand.off === 'places' ? placesOf(card) : null;
  return pulse && quadUrl ? <PlacesBand pulse={pulse} quadUrl={quadUrl} now={now} where="lead" arriving={arriving} onAct={act} /> : null;
}
