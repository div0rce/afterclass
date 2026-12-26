'use client';

// apps/web — the playable moment card (docs/MOMENTS.md, docs/FEED.md §7.14): something another
// player's finished game left behind. Every game shares this one body: the player behind the
// counter, the hook the numbers earned, and either throws picked in place or a key into the game.
// The words come from `@quad/core` `moments`; what the other side threw arrives only with the result.
import { useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import { moments, rps } from '@quad/core';
import { api } from './api';
import { MomentScene, Throw, TurfScene } from './feed-art';
import type { RoomKey } from './rooms';

const NAME: Readonly<Record<rps.Move, string>> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };

/** The room each game's moments borrow their color from. A game not listed is one of the arcade's. */
const ROOM: Readonly<Record<string, RoomKey>> = { daily: 'daily', quick: 'rps', rps: 'rps', quad: 'games', squirrels: 'squirrels' };
export const momentRoom = (game: string): RoomKey => ROOM[game] ?? 'games';

/** Where a moment that is played in its own game leads. Null: that game cannot be opened from here. */
export function momentHref(game: string, quadUrl: string | null): string | null {
  if (game === 'daily') return '/daily';
  if (game === 'squirrels') return '/squirrels';
  if (game === 'quad') return quadUrl ? new URL('/canvas', quadUrl).toString() : null;
  return null;
}

/**
 * Take the try, then leave for the game that decides it. The game is opened only once the try is
 * known to be stored: a player sent on without one would play for nothing. Null when they left.
 */
export async function leaveFor(path: string, open: () => void): Promise<{ readonly message: string; readonly gone: boolean } | null> {
  const res = await api<moments.TryResponse>('POST', path, {});
  if (!res.ok) return { message: res.message, gone: refused(res.status) };
  open();
  return null;
}

/** Refused for good: the hand moved on, the day is over, or the try was had. Anything else can be sent again. */
const refused = (status: number): boolean => status === 404 || status === 409;

/** Throws a card asks for: a hand of three, or as many as the match has left. Zero: played elsewhere. */
export function throwsOf(card: Pick<moments.MomentCard, 'game' | 'type' | 'play'>): number {
  if (card.type === 'ghost' && card.game === 'quick') return 3;
  const left = card.play['throws'];
  return card.type === 'replay' && typeof left === 'number' && Number.isInteger(left) ? Math.min(moments.REPLAY_MAX_THROWS, Math.max(0, left)) : 0;
}

/** The number on the plate: the score to beat, the run to end, or where the match stands. */
export function plateOf(card: Pick<moments.MomentCard, 'facts' | 'play' | 'type'>): string | null {
  if (card.type === 'replay') return `${String(card.play['mine'] ?? 0)}-${String(card.play['theirs'] ?? 0)}`;
  const { score, streak } = card.facts;
  if (score !== undefined) return score.toLocaleString('en-US');
  return streak !== undefined ? `x${streak.toLocaleString('en-US')}` : null;
}

type ArtCard = Pick<moments.MomentCard, 'type' | 'owner' | 'facts' | 'play'>;

/** The scene of a moment: ground somebody holds, or the player and the number to beat. */
export function MomentArt({ card, mood = 'glad' }: { readonly card: ArtCard; readonly mood?: 'glad' | 'out' | 'plain' }): ReactElement {
  if (card.type === 'turf' && card.facts.held !== undefined && mood === 'glad') return <TurfScene owner={card.owner} part={String(card.play['part'] ?? 'middle')} held={card.facts.held} />;
  return <MomentScene owner={card.owner} plate={plateOf(card)} mood={mood} />;
}

const isMoves = (raw: unknown): raw is readonly rps.Move[] => Array.isArray(raw) && raw.every(rps.isMove);

/** The other side's throws the reader met: a hand's `theirs`, or as much of a match as was `met`. */
export function metOf(result: moments.TryResponse): readonly rps.Move[] {
  const raw = result.reveal?.['theirs'] ?? result.reveal?.['met'];
  return isMoves(raw) ? raw : [];
}

export interface MomentView {
  readonly scene: ReactElement;
  readonly info: ReactElement;
  /** The try is decided, or there is nothing left to try: the card can be left. */
  readonly over: boolean;
  readonly state: 'open' | moments.Outcome;
}

/** The two halves of a moment card: what stands in the scene, and what is under it. */
export function useMoment(card: moments.MomentCard, quadUrl: string | null, onDone: (outcome: Exclude<moments.Outcome, 'open'>) => void, onLeave: () => void): MomentView {
  const router = useRouter();
  const [taken, setTaken] = useState(false);
  const [hand, setHand] = useState<readonly rps.Move[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<moments.TryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const wanted = throwsOf(card);
  const { line, small } = moments.lines(card);
  const words = moments.wordsOf(card.game, card.type);
  const path = `/api/v1/moments/${encodeURIComponent(card.moment)}/try`;

  const send = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const res = await api<moments.TryResponse>('POST', path, { moves: hand });
    setBusy(false);
    if (res.ok && res.data) {
      setResult(res.data);
      if (res.data.outcome !== 'open') onDone(res.data.outcome);
      return;
    }
    setError(res.message);
    if (refused(res.status)) setGone(true);
  };

  if (result && result.outcome !== 'open') {
    const met = metOf(result);
    return {
      over: true, state: result.outcome,
      scene: (
        <>
          <MomentArt card={card} mood={result.outcome === 'beat' ? 'out' : result.outcome === 'missed' ? 'glad' : 'plain'} />
          <ol className="fd-hand fd-theirs fx-throws fx-met">
            {met.map((move, i) => (
              <li key={i} data-took={rps.beats(move, hand[i] as rps.Move)}>
                <Throw move={move} />
              </li>
            ))}
          </ol>
        </>
      ),
      info: (
        <>
          <ol className="fd-hand fd-mine fx-throws">
            {/* A match stops when it is decided, so throws it never reached are not shown. */}
            {hand.slice(0, met.length).map((move, i) => (
              <li key={i} data-took={rps.beats(move, met[i] as rps.Move)}>
                <Throw move={move} />
                <span className="ac-sr">{NAME[move]}</span>
              </li>
            ))}
          </ol>
          <p className="ac-sr">{`Against ${met.map((move) => NAME[move]).join(', ')}`}</p>
          <h2 className="fd-line" role="status">
            {moments.outcomeLine(card, result.outcome)}
          </h2>
          <p className="fd-sub">{moments.tallyLine(result.tally)}</p>
        </>
      ),
    };
  }

  const scene = <MomentArt card={card} />;
  if (wanted === 0) {
    const href = momentHref(card.game, quadUrl);
    const open = (): void => {
      if (href === null) return;
      if (href.startsWith('/')) router.push(href);
      else window.location.assign(href);
    };
    const leave = async (): Promise<void> => {
      // Back on the card after leaving once: the try is had, so the key only leads there.
      if (taken) return open();
      setBusy(true);
      setError(null);
      const kept = await leaveFor(path, () => {
        setTaken(true);
        onLeave();
        open();
      });
      setBusy(false);
      if (kept) {
        setError(kept.message);
        setGone(kept.gone);
      }
    };
    const key = words?.key ?? 'Play';
    return {
      over: gone, state: 'open', scene,
      info: (
        <>
          <h2 className="fd-line" {...(error ? { role: 'status' } : {})}>
            {error ?? line}
          </h2>
          {small && !error ? <p className="fd-sub">{small}</p> : null}
          {href === null || gone ? null : (
            <button type="button" className="fd-key" disabled={busy} onClick={() => void leave()}>
              {key}
            </button>
          )}
        </>
      ),
    };
  }

  return {
    over: gone, state: 'open', scene,
    info: (
      <>
        <ol className="fd-hand fd-mine fx-throws">
          {Array.from({ length: wanted }, (_, i) => {
            const move = hand[i];
            return (
              <li key={i} data-empty={move === undefined}>
                {move ? (
                  <button type="button" className="fd-undo" disabled={busy || gone} onClick={() => setHand(hand.slice(0, i))} aria-label={`Take back throw ${i + 1}, ${NAME[move]}`}>
                    <Throw move={move} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
        <h2 className="fd-line" {...(error ? { role: 'status' } : {})}>
          {error ?? line}
        </h2>
        {small && !error ? <p className="fd-sub">{small}</p> : null}
        {gone ? null : hand.length < wanted ? (
          <div className="fd-throws">
            {rps.MOVES.map((move) => (
              <button key={move} type="button" className="fd-pick" onClick={() => setHand([...hand, move])} aria-label={NAME[move]}>
                <Throw move={move} />
              </button>
            ))}
          </div>
        ) : (
          <button type="button" className="fd-key" disabled={busy} onClick={() => void send()}>
            {words?.key ?? 'Throw'}
          </button>
        )}
      </>
    ),
  };
}
