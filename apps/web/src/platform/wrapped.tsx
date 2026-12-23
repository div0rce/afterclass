'use client';

// apps/web — Semester Wrapped (docs/WRAPPED.md): the term, one number to a card. A card is a picture
// the size of a phone story, drawn by the server from the player's own stored numbers; the page shows
// that picture and the Share key hands over the same file. Before the last day of classes there is
// one card that says when it opens, and a player with nothing to show gets one that sends them to play.
import './wrapped.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { wrapped } from '@quad/core';
import { useApi } from './api';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { SignInLink } from './ui';
import { CARD_COLOR, CardArt } from './wrapped-art';
import { cardFile, cardSrc, shareCard, type Handed } from './wrapped-share';

/** "May 3": the day a term's Wrapped opens. A campus date, so it reads the same on every clock. */
export function opensLine(opensOn: string): string {
  return `Opens ${new Date(`${opensOn}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}.`;
}

/** What the Share key says after it was pressed. */
export function handedWord(result: Handed | null): string {
  if (result === 'shared') return 'Shared';
  if (result === 'saved') return 'Saved';
  if (result === 'failed') return 'Try again';
  return 'Share';
}

const light = (color: string): CSSProperties => ({ '--room': color, '--room-ink': '#0b0d1c' }) as CSSProperties;

/** A card that is not a number: what Wrapped says when it has no cards to show. */
function Blank({ kind, title, line, children, busy = false }: { readonly kind: wrapped.CardKind; readonly title: string; readonly line?: string; readonly children?: ReactNode; readonly busy?: boolean }): ReactElement {
  return (
    <div className="ac-room wr" style={light(CARD_COLOR[kind])}>
      <section className="sw-blank" {...(busy ? { 'aria-busy': true } : {})}>
        <div className="sw-scene">
          <CardArt kind={kind} />
        </div>
        <div className="sw-counter">
          <h1 className="sw-title">{title}</h1>
          {line ? <p className="sw-line">{line}</p> : null}
          {children}
        </div>
      </section>
    </div>
  );
}

function Cards({ term, cards }: { readonly term: NonNullable<wrapped.WrappedResponse['term']>; readonly cards: readonly wrapped.WrappedCard[] }): ReactElement {
  const reel = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(0);
  const [handed, setHanded] = useState<Handed | null>(null);
  const [busy, setBusy] = useState(false);
  const card = cards[Math.min(at, cards.length - 1)] as wrapped.WrappedCard;
  // One sitting's pictures: a new account on this page mounts this again and asks for its own.
  const [mount] = useState(() => Date.now().toString(36));
  const src = cardSrc(card.kind, mount);
  const name = wrapped.fileName(term.code, card.kind);
  // The file for the card in view is fetched before the tap, so Share can open the sheet while the tap still counts.
  const ready = useRef<{ src: string; file: Promise<File | null> } | null>(null);
  const inView = useRef(src);
  useEffect(() => {
    inView.current = src;
    ready.current = { src, file: cardFile(src, name) };
  }, [src, name]);

  const go = useCallback((to: number): void => {
    const el = reel.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: Math.max(0, Math.min(cards.length - 1, to)) * el.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  }, [cards.length]);

  useEffect(() => {
    const el = reel.current;
    if (!el) return;
    const where = (): void => {
      setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
      setHanded(null);
    };
    el.addEventListener('scroll', where, { passive: true });
    return () => el.removeEventListener('scroll', where);
  }, []);

  const share = async (): Promise<void> => {
    setBusy(true);
    const held = ready.current?.src === src ? await ready.current.file : null;
    // A fetch that failed before the tap is tried once more after it.
    const result = await shareCard({ src, name, text: wrapped.cardText(card, term), ready: held ? Promise.resolve(held) : undefined });
    setBusy(false);
    // The word belongs to the card that was handed over: a player who has moved on does not see it on the next one.
    if (inView.current === src) setHanded(result === 'cancelled' ? null : result);
  };

  return (
    <div className="ac-room wr" style={light(CARD_COLOR[card.kind])}>
      <h1 className="ac-sr">{`${term.title}, wrapped`}</h1>
      <ol className="sw-dots" aria-label={`Card ${at + 1} of ${cards.length}`}>
        {cards.map((c, i) => (
          <li key={c.kind} {...(i <= at ? { 'data-on': true } : {})} />
        ))}
      </ol>
      <ol
        ref={reel}
        className="sw-reel"
        tabIndex={0}
        aria-label="Your cards"
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') go(at + 1);
          else if (event.key === 'ArrowLeft') go(at - 1);
          else return;
          event.preventDefault();
        }}
      >
        {cards.map((c, i) => (
          <li key={c.kind} className="sw-slide">
            {/* The picture is the card: drawn by the server from the stored numbers, and the file Share hands over. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sw-card" src={cardSrc(c.kind, mount)} alt={wrapped.cardText(c, term)} width={1080} height={1920} loading={i < 2 ? 'eager' : 'lazy'} decoding="async" />
          </li>
        ))}
      </ol>
      <div className="sw-bar">
        <button type="button" className="sw-turn" aria-label="Previous card" disabled={at <= 0} onClick={() => go(at - 1)}>
          <Sprite name="undo" size={20} />
        </button>
        <button type="button" className="sw-key" disabled={busy} onClick={() => void share()}>
          {handedWord(handed)}
        </button>
        <button type="button" className="sw-turn" aria-label="Next card" disabled={at >= cards.length - 1} onClick={() => go(at + 1)}>
          <Sprite name="redo" size={20} />
        </button>
      </div>
      <p className="ac-sr" role="status">
        {handed === 'saved' ? 'The picture was saved.' : handed === 'shared' ? 'Shared.' : handed === 'failed' ? "Couldn't get the picture." : ''}
      </p>
    </div>
  );
}

const Play = (): ReactElement => (
  <Link className="sw-key" href="/arcade">
    Play today
  </Link>
);

export function WrappedRoom(): ReactElement {
  const { player } = usePlayer();
  // Keyed by who is looking: when the account changes in another tab, the last player's numbers and pictures go.
  return <Mine key={player ? `@${player.card.handle}:${player.university.slug}` : 'visitor'} player={player} />;
}

function Mine({ player }: { readonly player: ReturnType<typeof usePlayer>['player'] }): ReactElement {
  // Wait until we know who is looking, so a signed-in player never sees the signed-out card flash by.
  const loaded = useApi<wrapped.WrappedResponse>(player ? '/api/v1/wrapped' : null);
  if (player === undefined || (player && loaded.data === undefined)) {
    return (
      <Blank kind="days" title="Semester Wrapped" busy>
        <p className="ac-sr" role="status">
          Loading your semester
        </p>
        <span className="sw-ghost" />
      </Blank>
    );
  }
  if (!player) {
    return (
      <Blank kind="days" title="Semester Wrapped" line="Sign in to see yours.">
        <SignInLink className="sw-key" />
      </Blank>
    );
  }
  const data = loaded.data;
  if (!data) {
    return (
      <Blank kind="pixels" title="That didn't load" line={loaded.error}>
        <button type="button" className="sw-key" onClick={loaded.reload}>
          Try again
        </button>
      </Blank>
    );
  }
  if (data.state === 'early' && data.term) {
    return (
      <Blank kind="days" title={`${data.term.title}, wrapped`} line={opensLine(data.term.opensOn)}>
        <Play />
      </Blank>
    );
  }
  if (data.state !== 'open' || !data.term) {
    return (
      <Blank kind="days" title="No semester to wrap yet" line="It opens on the last day of classes.">
        <Play />
      </Blank>
    );
  }
  if (data.cards.length === 0) {
    return (
      <Blank kind="streak" title={`${data.term.title}, wrapped`} line="You sat this one out. The next one starts with one game.">
        <Play />
      </Blank>
    );
  }
  return <Cards term={data.term} cards={data.cards} />;
}
