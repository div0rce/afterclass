'use client';

// apps/web — the feed's stored cards (docs/FEED.md §3a): what happened to the reader and what the
// whole campus is told. Each is one scene, one line, at most one small line and one key, like every
// other card; the words are worked out here from the stored numbers and nothing else.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { feed as words, moments, wrapped, type feed } from '@quad/core';
import { AddedScene, BracketScene, DropScene, EventScene, HuntScene, JoinScene, MomentScene, NoteScene, ResultScene, RoomWeekScene, SharedScene, StampedScene, TerritoryScene, WrappedScene } from './feed-art';
import { HallPicture } from './blackout-hall';
import { Card } from './feed-card';
import { MomentArt, momentRoom } from './feed-moment';
import { GuildEmblem } from './social';

// The words are the server's too (packages/core/src/feed/words.ts): the iPhone app is sent the same ones.
/** The reader's own time zone: the rules in core are told whose clock to use, never left to find one. */
export const readerZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const { territoryLine, territorySub, sharedLine, stampedLine, stampedSub, bracketLine, bracketSub, wrappedLine, wrappedSub, roomWeekLine, blackoutLine, blackoutSub, huntLine, huntSub, resultLine, eventWhen, eventPage, clubSub, standingLine, standingShort, archiveHref, dayWord } = words;

const n = (v: number): string => v.toLocaleString('en-US');
const some = (v: number, one: string, many: string): string => `${n(v)} ${v === 1 ? one : many}`;

/** Unpack one timelapse frame onto pixels: a byte a cell, an index into the film's palette. */
export function paintFrame(film: Pick<feed.TimelapseResponse, 'palette'>, frame: string, into: Uint8ClampedArray, empty = [30, 36, 86]): void {
  const bytes = atob(frame);
  const rgb = film.palette.map((hex) => (/^#[0-9a-f]{6}$/i.test(hex) ? [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] : empty));
  for (let i = 0; i < bytes.length && i * 4 + 3 < into.length; i++) {
    const [r, g, b] = rgb[bytes.charCodeAt(i)] ?? empty;
    into[i * 4] = r ?? 0;
    into[i * 4 + 1] = g ?? 0;
    into[i * 4 + 2] = b ?? 0;
    into[i * 4 + 3] = 255;
  }
}

const FRAME_MS = 280;
/** The finished board is held this many beats before the film starts over. */
const HOLD = 6;

/** A finished week played back: the canvas filling in, then holding on how it ended. */
function Film({ term, campus }: { readonly term: string; readonly campus: string | null }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const [film, setFilm] = useState<feed.TimelapseResponse | null>(null);
  useEffect(() => {
    let live = true;
    // Asked for plainly, not through `api()`: that helper never keeps a response, and a finished week's film is kept by the browser for a day.
    fetch(`/api/v1/feed/timelapse/${encodeURIComponent(term)}${campus ? `?campus=${encodeURIComponent(campus)}` : ''}`, { credentials: 'include' })
      .then((res) => (res.ok ? (res.json() as Promise<feed.TimelapseResponse>) : null))
      .then((body) => {
        if (live && body && Array.isArray(body.frames)) setFilm(body);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [term, campus]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !film || film.frames.length === 0) return undefined;
    canvas.width = film.width;
    canvas.height = film.height;
    const image = ctx.createImageData(film.width, film.height);
    const show = (i: number): void => {
      paintFrame(film, film.frames[Math.min(i, film.frames.length - 1)] ?? '', image.data);
      ctx.putImageData(image, 0, 0);
    };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Reduced motion, and the first paint: how the week ended.
    show(film.frames.length - 1);
    if (still || film.frames.length === 1) return undefined;
    let beat = 0;
    let timer: ReturnType<typeof setInterval> | null = null;
    const seen = new IntersectionObserver(([entry]) => {
      if (timer) clearInterval(timer);
      timer = null;
      if (!entry?.isIntersecting) return;
      beat = 0;
      timer = setInterval(() => {
        show(beat % (film.frames.length + HOLD));
        beat++;
      }, FRAME_MS);
    }, { threshold: 0.5 });
    seen.observe(canvas);
    return () => {
      seen.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [film]);
  return <canvas ref={ref} className="fd-film" width={1} height={1} />;
}

export function Stored({ card, quadUrl, campus = null }: { readonly card: Exclude<feed.StoredCard, feed.SettledCard | feed.SaidCard | feed.StandingCard>; readonly quadUrl: string | null; /** A visitor's campus. */ readonly campus?: string | null }): ReactElement {
  if (card.kind === 'territory') {
    const canvas = quadUrl ? new URL('/canvas', quadUrl).toString() : null;
    return (
      <Card room="games" kind="territory" style={{ '--room': '#cc0033', '--room-ink': '#fff' } as CSSProperties} scene={<TerritoryScene cells={card.cells} where={card.where} />}>
        <h2 className="fd-line">{territoryLine(card)}</h2>
        <p className="fd-sub">{territorySub(card)}</p>
        {canvas ? (
          <a className="fd-key" href={canvas}>
            Take them back
          </a>
        ) : null}
      </Card>
    );
  }
  if (card.kind === 'held') {
    const first = card.people[0];
    return (
      <Card room={momentRoom(card.game)} kind="held" word="Yours" people={card.people} scene={first ? <MomentScene owner={first} plate={null} /> : <JoinScene />}>
        <h2 className="fd-line">{moments.heldLine(card)}</h2>
        {first ? (
          <Link className="fd-key" href={`/u/${encodeURIComponent(first.handle)}`}>
            See @{first.handle}
          </Link>
        ) : null}
      </Card>
    );
  }
  if (card.kind === 'tried') {
    return (
      <Card room={momentRoom(card.game)} kind="tried" word={card.outcome === 'beat' ? 'Beat' : card.outcome === 'level' ? 'Level' : 'Miss'} people={[card.owner]} scene={<MomentArt card={card} mood={card.outcome === 'beat' ? 'out' : 'glad'} />}>
        <h2 className="fd-line">{moments.triedLine(card)}</h2>
        <Link className="fd-key" href={`/u/${encodeURIComponent(card.owner.handle)}`}>
          See @{card.owner.handle}
        </Link>
      </Card>
    );
  }
  if (card.kind === 'added') {
    return (
      <Card room="daily" kind="added" {...dayWord(card)} scene={<AddedScene />}>
        <h2 className="fd-line">You were right. We added it.</h2>
        <p className="fd-sub">
          {card.answer}, +{n(card.points)}
        </p>
        <Link className="fd-key" href="/daily">
          See the answers
        </Link>
      </Card>
    );
  }
  if (card.kind === 'stamped') {
    const sub = stampedSub(card);
    return (
      <Card room="room" kind="stamped" people={card.people} scene={<StampedScene stamps={card.stamps} />}>
        <h2 className="fd-line">{stampedLine(card)}</h2>
        {sub ? <p className="fd-sub">{sub}</p> : null}
        <Link className="fd-key" href="/room">
          See your wall
        </Link>
      </Card>
    );
  }
  if (card.kind === 'bracket') {
    return (
      <Card room="bracket" kind="bracket" scene={<BracketScene />}>
        <h2 className="fd-line">{bracketLine(card)}</h2>
        <p className="fd-sub">{bracketSub(card)}</p>
        <Link className="fd-key" href={campus ? `/bracket?campus=${encodeURIComponent(campus)}` : '/bracket'}>
          See the bracket
        </Link>
      </Card>
    );
  }
  if (card.kind === 'wrapped') {
    return (
      <Card room="wrapped" kind="wrapped" scene={<WrappedScene n={wrapped.cardNumber(card.first.n)} />}>
        <h2 className="fd-line">{wrappedLine(card)}</h2>
        <p className="fd-sub">{wrappedSub(card)}</p>
        <Link className="fd-key" href="/wrapped">
          Open it
        </Link>
      </Card>
    );
  }
  if (card.kind === 'roomweek') {
    return (
      <Card room="room" kind="roomweek" people={card.mine ? [] : [card.owner]} scene={<RoomWeekScene />}>
        <h2 className="fd-line">{roomWeekLine(card)}</h2>
        <Link className="fd-key" href={card.mine ? '/room' : `/room/${encodeURIComponent(card.owner.handle)}`}>
          {card.mine ? 'See your room' : 'Visit'}
        </Link>
      </Card>
    );
  }
  if (card.kind === 'shared') {
    const first = card.people[0];
    return (
      <Card room="daily" kind="shared" {...dayWord(card)} people={card.people} scene={<SharedScene people={card.people} />}>
        <h2 className="fd-line">{sharedLine(card)}</h2>
        {first ? (
          <Link className="fd-key" href={`/u/${first.handle}`}>
            See @{first.handle}
          </Link>
        ) : null}
      </Card>
    );
  }
  if (card.kind === 'result') {
    const href = archiveHref(quadUrl, card.term);
    return (
      <Card room="games" kind="result" style={{ '--room': '#cc0033', '--room-ink': '#fff' } as CSSProperties} people={card.top ? [card.top.player] : []} scene={<ResultScene film={<Film term={card.term} campus={campus} />} />}>
        <h2 className="fd-line">{resultLine(card)}</h2>
        {card.top ? (
          <p className="fd-sub">
            @{card.top.player.handle} placed the most: {n(card.top.placed)}
          </p>
        ) : null}
        {href ? (
          <a className="fd-key" href={href}>
            See the canvas
          </a>
        ) : null}
      </Card>
    );
  }
  if (card.kind === 'hunt') {
    const sub = huntSub(card);
    return (
      <Card room="hunt" kind="hunt" word="Hunt" scene={<HuntScene finds={card.result.finds} />}>
        <h2 className="fd-line">{huntLine(card)}</h2>
        {sub ? <p className="fd-sub">{sub}</p> : null}
        <Link className="fd-key" href={campus ? `/hunt?campus=${encodeURIComponent(campus)}` : '/hunt'}>
          See The Hunt
        </Link>
      </Card>
    );
  }
  if (card.kind === 'blackout') {
    const hall = words.blackoutHall(card);
    return (
      <Card room="blackout" kind="blackout" scene={<div className="bo-sky">{hall ? <HallPicture art={hall.art} day={card.day} lit={hall.lit} /> : null}</div>}>
        <h2 className="fd-line">{blackoutLine(card)}</h2>
        <p className="fd-sub">{blackoutSub(card)}</p>
        <Link className="fd-key" href={campus ? `/blackout?campus=${encodeURIComponent(campus)}` : '/blackout'}>
          See the halls
        </Link>
      </Card>
    );
  }
  if (card.kind === 'event') {
    return (
      <Card room="events" kind="event" scene={<EventScene {...eventPage(card.startsAt, readerZone())} />}>
        <h2 className="fd-line">{card.title}</h2>
        <p className="fd-sub">{eventWhen(card.startsAt, readerZone())}</p>
        <Link className="fd-key" href={`/events/${encodeURIComponent(card.slug)}`}>
          {card.open ? 'Sign up' : 'See it'}
        </Link>
      </Card>
    );
  }
  if (card.kind === 'club') {
    return (
      <Card room="events" kind="club" scene={<EventScene {...eventPage(card.startsAt, readerZone())} />}>
        <h2 className="fd-line">{card.title}</h2>
        <p className="fd-sub">{clubSub(card, readerZone())}</p>
        <Link className="fd-key" href="/whats-on">
          See what&apos;s on
        </Link>
      </Card>
    );
  }
  return (
    <Card room="feed" kind="note" scene={<NoteScene />}>
      <h2 className="fd-line">{card.line}</h2>
      {card.href ? (
        <Link className="fd-key" href={card.href}>
          Open
        </Link>
      ) : null}
    </Card>
  );
}

/** The reader's crew on the week's board, as its own card: only when there is no game of the week to carry it. */
export function Standing({ card }: { readonly card: feed.StandingCard }): ReactElement {
  return (
    <Card room="guilds" kind="standing" word={`#${n(card.rank)}`} scene={<DropScene people={[]} count={0}><GuildEmblem emblem={card.guild.emblem} size={112} /></DropScene>}>
      <h2 className="fd-line">{standingLine(card)}</h2>
      <p className="fd-sub">{some(card.guild.weekScore, 'point', 'points')}</p>
      <Link className="fd-key" href={`/guilds/${card.guild.slug}`}>
        See the crew
      </Link>
    </Card>
  );
}
