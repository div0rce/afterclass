'use client';

// apps/web — the feed's endless mix (docs/FEED.md §7): after the catch-up every card is
// something to do. Cards come a few at a time as the reader nears the end. Each card reports how long
// it was on screen and whether its own thing was done, which is all the feed learns from. When there
// is nothing left the scroll says so and stops: it never repeats a card to look endless.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { feed as words, moments, turns, type feed, type rounds, type platform } from '@quad/core';
import { titleOf } from '@quad/config';
import { api } from './api';
import { BoardScene, DoorScene, DropScene, EventScene, PixelScene, QuietScene } from './feed-art';
import { eventPage, eventWhen, readerZone } from './feed-stored';
import { CALL_WORD, CallScene, callLine, callOutcome } from './feed-call';
import { Card, NIGHT } from './feed-card';
import { feel } from './feed-juice';
import { useMatch } from './feed-match';
import { momentHref, momentRoom, useMoment } from './feed-moment';
import { useRound, type RoundProps } from './feed-round';
import { AdvanceLine, ReelSwitches, useAdvance, useReelRun } from './feed-run';
import { backedLine, SaidSplit, useSaid } from './feed-said';
import { gameCover, roomOf } from './game-cover';
import { inShell } from './native';
import { Sprite } from './pixels';
import { Sponsored } from './feed-sponsor';
import type { RoomKey } from './rooms';
import { GuildEmblem } from './social';

// The words are the server's too (packages/core/src/feed/words.ts): the iPhone app is sent the same ones.
export const { MIX_ROOM, boardLine, seatsLine, until } = words;

/** Quad's own red, for the card about its canvas. */
const QUAD = { '--room': '#cc0033', '--room-ink': '#fff' } as CSSProperties;

/** Empty pages of the mix read in a row before the page waits for the reader to move again. */
const EMPTY_PAGES = 6;

/** The shortest time on screen worth telling the server about (`feed.FLICK_MS`). */
const FLICK_MS = 200;

const n = (value: number): string => value.toLocaleString('en-US');

/**
 * The cards to draw, of the cards the mix has sent. A quick match nobody has thrown yet holds back
 * the match right behind it: two of the same empty card in a row is one card twice. The held one is
 * drawn once the match before it has been thrown. `played` holds the ids of matches the reader has thrown.
 */
export function drawn(cards: readonly feed.MixCard[], played: ReadonlySet<string>): feed.MixCard[] {
  const out: feed.MixCard[] = [];
  for (const card of cards) {
    const last = out[out.length - 1];
    if (card.kind === 'match' && last?.kind === 'match' && !played.has(last.id)) continue;
    out.push(card);
  }
  return out;
}

/** Tell the server what happened to a card. `keepalive` lets it finish when the tap leaves the page. */
function report(id: string, mark: feed.MixMark): void {
  void fetch(`/api/v1/feed/mix/${encodeURIComponent(id)}`, {
    method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(mark),
  }).catch(() => undefined);
}

interface SlotProps {
  readonly card: feed.MixCard;
  readonly room: RoomKey;
  readonly word?: string;
  readonly scene: ReactNode;
  /** The scene carries something to read or press. */
  readonly sceneRead?: boolean;
  readonly people?: readonly platform.PlayerCard[];
  readonly onLess: () => void;
  readonly style?: CSSProperties;
  /** The card's own element, when the card moves the reel on after it is played. */
  readonly cardRef?: RefObject<HTMLElement | null>;
  /** The reel is waiting to move on from this card. */
  readonly going?: boolean;
  /** A sticker on the scene: "Caught up", on the first card below the news. */
  readonly tag?: string | undefined;
  /** What the card is called in its styles, when that is not its own kind: a moment that is a round. */
  readonly kind?: string;
  /** The game on the card, where it is played on it. */
  readonly game?: string;
  /** Where a played card stands, for its styles. */
  readonly state?: string;
  readonly children: ReactNode;
}

/**
 * One card's frame: it times itself while at least half of it is on screen, reports once it has
 * been seen for a second and again when it leaves, and carries "Show less".
 */
function Slot({ card, room, word, scene, sceneRead = false, people, onLess, style, cardRef, going = false, tag, kind = card.kind, game, state, children }: SlotProps): ReactElement {
  const own = useRef<HTMLElement>(null);
  const ref = cardRef ?? own;
  const clock = useRef({ since: 0, total: 0, sent: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const c = clock.current;
    const total = (): number => c.total + (c.since ? performance.now() - c.since : 0);
    const send = (): void => {
      const ms = Math.round(total());
      // A card flicked past is told too: leaving at once says as much as staying.
      if (ms >= FLICK_MS && ms > c.sent) {
        c.sent = ms;
        report(card.id, { ms });
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver((entries) => {
      // Half the card, not its top edge peeking under the card before it.
      const on = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5);
      if (on && !c.since) {
        c.since = performance.now();
        // Until a showing has been told, the clock is set again each time the card comes back.
        if (c.sent < 1000) timer = setTimeout(send, 1000 - Math.min(1000, c.total) + 20);
      } else if (!on && c.since) {
        c.total += performance.now() - c.since;
        c.since = 0;
        clearTimeout(timer);
        send();
      }
    }, { threshold: 0.5 });
    seen.observe(el);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, [card.id, ref]);
  // A tap on the card's own thing (anything inside `data-done`) is what "done" means.
  const tapped = (event: MouseEvent<HTMLElement>): void => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-done]')) return;
    const c = clock.current;
    report(card.id, { done: true, ms: Math.round(c.total + (c.since ? performance.now() - c.since : 0)) });
  };
  return (
    <Card
      cardRef={ref}
      room={room}
      kind={kind}
      scene={
        <>
          {scene}
          {tag ? <span className="fd-tag fx-tag">{tag}</span> : null}
        </>
      }
      sceneRead={sceneRead}
      onClickCapture={tapped}
      {...(game ? { 'data-game': game } : {})}
      {...(state ? { 'data-state': state } : {})}
      {...(word ? { word } : {})}
      {...(style ? { style } : {})}
      {...(people ? { people } : {})}
      tool={
        <>
          <button type="button" className="fd-tool" onClick={onLess} aria-label="Show less like this" title="Show less like this">
            <Sprite name="cross" size={20} />
          </button>
          <ReelSwitches />
        </>
      }
    >
      <AdvanceLine going={going} />
      {children}
    </Card>
  );
}

/** The way on for a played card when the reel is not moving by itself. */
function NextKey({ show }: { readonly show: boolean }): ReactElement | null {
  const { next } = useReelRun();
  return show ? (
    <button type="button" className="fd-key" onClick={next}>
      Next
    </button>
  ) : null;
}

function MatchSlot({ card, onLess, onPlayed, tag }: { readonly card: feed.MatchMixCard; readonly onLess: () => void; readonly onPlayed: () => void; readonly tag?: string | undefined }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const { score } = useReelRun();
  const advance = useAdvance(ref);
  const [thrown, setThrown] = useState(false);
  const match = useMatch(card, (result) => {
    report(card.id, { done: true });
    setThrown(true);
    // A hand that waits has no result yet, so it neither carries a run on nor ends it.
    score(result.state !== 'played' || result.score.outcome === 'drew' ? 'level' : result.score.outcome === 'won' ? 'right' : 'wrong');
    onPlayed();
    advance.go();
  });
  return (
    <Slot card={card} room="rps" word="Quick match" scene={match.scene} onLess={onLess} cardRef={ref} going={advance.going} tag={tag} {...(match.opponent ? { people: [match.opponent] } : {})}>
      {match.info}
      <NextKey show={thrown && !advance.going} />
    </Slot>
  );
}

/** A settled split to vote on in place. The tap on an answer's key is the card's own thing. */
function SaidSlot({ card, onLess, line, tag }: { readonly card: feed.SaidMixCard; readonly onLess: () => void; readonly line: string; readonly tag?: string | undefined }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const advance = useAdvance(ref);
  const said = useSaid(card.said, () => {
    feel('tap');
    advance.go();
  });
  return (
    <Slot card={card} room="daily" word="Said" sceneRead scene={<SaidSplit said={said} canVote />} onLess={onLess} cardRef={ref} going={advance.going} tag={tag}>
      <h2 className="fd-line">{card.said.prompt}</h2>
      <p className="fd-sub" aria-live="polite">
        {said.failed ? 'That did not save. Tap again.' : backedLine(said.split, said.mine) ?? line}
      </p>
      <NextKey show={said.mine !== null && !said.failed && !advance.going} />
    </Slot>
  );
}

/**
 * "Call it": one tap says which of two answers more of the campus gave. The counts came with the
 * card, so it answers at once; the tap is reported as the card's own thing by the frame.
 */
function CallSlot({ card, onLess, tag }: { readonly card: feed.CallMixCard; readonly onLess: () => void; readonly tag?: string | undefined }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const { score } = useReelRun();
  const advance = useAdvance(ref);
  const [picked, setPicked] = useState<string | null>(null);
  const outcome = picked === null ? 'open' : callOutcome(card, picked);
  const pick = (id: string): void => {
    if (picked !== null) return;
    setPicked(id);
    score(callOutcome(card, id) === 'right' ? 'right' : 'wrong');
    advance.go();
  };
  return (
    <Slot card={card} room="daily" word={CALL_WORD[outcome]} sceneRead scene={<CallScene card={card} picked={picked} onPick={pick} />} onLess={onLess} cardRef={ref} going={advance.going} tag={tag} state={outcome}>
      <h2 className="fd-line">{card.prompt}</h2>
      <p className="fd-sub" role="status">
        {picked === null ? 'Which did more players say?' : callLine(card, picked)}
      </p>
      <NextKey show={picked !== null && !advance.going} />
    </Slot>
  );
}

/** A moment this page has words for, and whose game can be opened from here when that is where it is played. */
export const momentUsable = (card: Pick<moments.MomentCard, 'game' | 'type'>, quadUrl: string | null): boolean =>
  moments.wordsOf(card.game, card.type) !== null && (!moments.DEFERRED.has(card.type) || momentHref(card.game, quadUrl) !== null);

/** What another player's finished game left to be played (docs/MOMENTS.md): in the card, or in the game it came from. */
function MomentSlot({ card, quadUrl, onLess, tag }: { readonly card: feed.MomentMixCard; readonly quadUrl: string | null; readonly onLess: () => void; readonly tag?: string | undefined }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const { score } = useReelRun();
  const advance = useAdvance(ref);
  const moment = useMoment(card, quadUrl, (outcome) => {
    report(card.id, { done: true });
    score(outcome === 'beat' ? 'right' : outcome === 'missed' ? 'wrong' : 'level');
    advance.go();
  }, () => report(card.id, { done: true }));
  const words = moments.wordsOf(card.game, card.type);
  return (
    <Slot
      card={card} room={momentRoom(card.game)} scene={moment.scene} people={[card.owner]} onLess={onLess} cardRef={ref} going={advance.going} tag={tag} state={moment.state}
      {...(words ? { word: words.poster } : {})} {...(card.game === 'quad' ? { style: QUAD } : {})}
    >
      {moment.info}
      <NextKey show={moment.over && !advance.going} />
    </Slot>
  );
}

/** A short go at a game, played in the card (docs/FEED.md §7.17): on its own, or against the one another player left. */
function RoundSlot({ card, game, name, against, onLess, tag }: { readonly card: feed.RoundMixCard | feed.MomentMixCard; readonly game: rounds.RoundGame; readonly name: string; readonly against?: RoundProps['against']; readonly onLess: () => void; readonly tag?: string | undefined }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const round = useRound({ game, name, id: card.id, card: ref, against, onPlayed: () => report(card.id, { done: true }) });
  return (
    <Slot card={card} kind="round" game={game} room={momentRoom(game)} sceneRead scene={round.scene} onLess={onLess} cardRef={ref} tag={tag} state={round.state} {...(round.style ? { style: round.style } : {})} {...(card.kind === 'moment' ? { people: [card.owner] } : {})}>
      {round.info}
    </Slot>
  );
}

/**
 * The scroll below the line. `renderNews` draws a card of news the way the catch-up does, so
 * "Earlier this week" looks like what it is.
 */
export type NewsFrame = (parts: Omit<SlotProps, 'card' | 'onLess'>) => ReactElement;

/** What every card of the mix is drawn with, besides itself. */
export interface MixDraw {
  readonly quadUrl: string | null;
  readonly saidLine: (card: feed.SaidCard) => string;
  readonly renderNews: (news: feed.NewsCard, frame: NewsFrame) => ReactElement;
  readonly onLess: () => void;
  readonly onPlayed: () => void;
  readonly tag?: string | undefined;
}

/** One card of the mix. */
export function mixCard(card: feed.MixCard, { quadUrl, saidLine, renderNews, onLess, onPlayed, tag }: MixDraw): ReactElement {
  if (card.kind === 'sponsor') return <Sponsored key={card.id} card={card} />;
  if (card.kind === 'call') return <CallSlot key={card.id} card={card} onLess={onLess} tag={tag} />;
  if (card.kind === 'match') return <MatchSlot key={card.id} card={card} onLess={onLess} tag={tag} onPlayed={onPlayed} />;
  if (card.kind === 'round') return <RoundSlot key={card.id} card={card} game={card.game} name={card.name} onLess={onLess} tag={tag} />;
  if (card.kind === 'moment' && words.isRoundMoment(card)) {
    const { line, small } = moments.lines(card);
    return <RoundSlot key={card.id} card={card} game={card.game} name={titleOf(card.game, inShell())} against={{ moment: card.moment, line, small }} onLess={onLess} tag={tag} />;
  }
  if (card.kind === 'moment') return <MomentSlot key={card.id} card={card} quadUrl={quadUrl} onLess={onLess} tag={tag} />;
  if (card.kind === 'said') return <SaidSlot key={card.id} card={card} onLess={onLess} tag={tag} line={saidLine(card.said)} />;
  if (card.kind === 'earlier') return renderNews(card.news, (parts) => <Slot key={card.id} card={card} onLess={onLess} tag={tag} {...parts} />);
  if (card.kind === 'pixel') {
    return (
      <Slot key={card.id} card={card} room="games" word="Quad" scene={<PixelScene />} onLess={onLess} tag={tag} style={QUAD}>
        <h2 className="fd-line">Your pixel is ready.</h2>
        <a className="fd-key" href={quadUrl ? new URL('/canvas', quadUrl).toString() : '/arcade'} data-done>
          Place it
        </a>
      </Slot>
    );
  }
  if (card.kind === 'game') {
    // The player's own next step in a game, on that game's cover. The server wrote the words (`turns.wordsOf`).
    const cover = gameCover(card.game, card.name);
    return (
      <Slot key={card.id} card={card} room={momentRoom(card.game)} scene={cover ? <span className="fd-cover">{cover.art}</span> : <QuietScene />} onLess={onLess} tag={tag} {...(cover ? { style: roomOf(cover) } : {})}>
        <h2 className="fd-line">{card.words.line}</h2>
        {card.words.sub ? <p className="fd-sub">{card.words.sub}</p> : null}
        <Link className="fd-key" href={card.words.href} aria-label={turns.keySaid(card.words, card.name)} data-done>
          {card.words.key}
        </Link>
      </Slot>
    );
  }
  if (card.kind === 'board') {
    return (
      <Slot key={card.id} card={card} room="scores" word={`#${n(card.rank)}`} scene={<BoardScene other={card.other} ahead={card.ahead} />} people={[card.other]} onLess={onLess} tag={tag}>
        <h2 className="fd-line">{boardLine(card)}</h2>
        <p className="fd-sub">
          #{n(card.rank)} on {card.board.name}
        </p>
        <Link className="fd-key" href={words.boardHref(card.board)} data-done>
          See the board
        </Link>
      </Slot>
    );
  }
  if (card.kind === 'room') {
    return (
      <Slot key={card.id} card={card} room="room" word="Room" scene={<DoorScene owner={card.owner} lit={card.lit} />} people={[card.owner]} onLess={onLess} tag={tag}>
        <h2 className="fd-line">{card.lit ? `@${card.owner.handle} is in` : `@${card.owner.handle}'s door is open`}</h2>
        <p className="fd-sub">{card.lit ? 'They played today. Go leave a stamp.' : 'Go see the place.'}</p>
        <Link className="fd-key" href={`/room/${encodeURIComponent(card.owner.handle)}`} data-done>
          Visit
        </Link>
      </Slot>
    );
  }
  if (card.kind === 'hint') {
    return (
      <Slot key={card.id} card={card} room="drop" word="Hint" scene={<DropScene people={[]} count={0}><b className="fx-mystery" aria-hidden="true">?</b></DropScene>} onLess={onLess} tag={tag}>
        <h2 className="fd-line">{card.drop.hint}</h2>
        <p className="fd-sub">{card.drop.name} is out there. Find it and tap or scan it.</p>
        <Link className="fd-key" href="/drops" data-done>
          See the drops
        </Link>
      </Slot>
    );
  }
  if (card.kind === 'event') {
    return (
      <Slot key={card.id} card={card} room="events" scene={<EventScene {...eventPage(card.event.startsAt, readerZone())} />} onLess={onLess} tag={tag}>
        <h2 className="fd-line">{card.event.title}</h2>
        <p className="fd-sub">{eventWhen(card.event.startsAt, readerZone())}</p>
        <Link className="fd-key" href={`/events/${encodeURIComponent(card.event.slug)}`} data-done>
          {card.event.open ? 'Sign up' : 'See it'}
        </Link>
      </Slot>
    );
  }
  return (
    <Slot key={card.id} card={card} room="guilds" word="Crew" scene={<span className="fd-emblem"><GuildEmblem emblem={card.guild.emblem} size={160} /></span>} onLess={onLess} tag={tag}>
      <h2 className="fd-line">{card.guild.name}</h2>
      <p className="fd-sub">{seatsLine(card.guild)}</p>
      <Link className="fd-key" href={`/guilds/${encodeURIComponent(card.guild.slug)}`} data-done>
        Meet them
      </Link>
    </Slot>
  );
}

export function Mix({ quadUrl, saidLine, renderNews, firstTag }: {
  readonly quadUrl: string | null;
  /** A sticker for the first card below the news: the catch-up is behind the reader. */
  readonly firstTag?: string;
  /** The small line of a split, said as the catch-up says it. */
  readonly saidLine: (card: feed.SaidCard) => string;
  /** A card of older news, drawn as the catch-up draws it, inside the frame it is given. */
  readonly renderNews: (news: feed.NewsCard, frame: NewsFrame) => ReactElement;
}): ReactElement {
  const [cards, setCards] = useState<readonly feed.MixCard[]>([]);
  const [played, setPlayed] = useState<ReadonlySet<string>>(new Set());
  const [end, setEnd] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const next = useRef<number | undefined>(undefined);
  const busy = useRef(false);
  const more = useRef<HTMLDivElement>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    // A page can come back empty with more behind it (every card on it was seen on an earlier visit),
    // so keep asking until there is a card to draw or the mix says it is over.
    for (let page = 0; page < EMPTY_PAGES; page += 1) {
      const res = await api<feed.MixResponse>('GET', `/api/v1/feed/mix${next.current === undefined ? '' : `?from=${next.current}`}`);
      if (!res.ok || !res.data) {
        busy.current = false;
        setFailed(true);
        return;
      }
      const data = res.data;
      setFailed(false);
      setCards((have) => [...have, ...data.cards.filter((c) => !have.some((h) => h.id === c.id))]);
      if (data.next === null) {
        setEnd(data.opensAt ?? '');
        break;
      }
      next.current = data.next;
      if (data.cards.length > 0) break;
    }
    busy.current = false;
  }, []);

  const usable = cards.filter((card) => (card.kind === 'moment' ? momentUsable(card, quadUrl) : card.kind !== 'pixel' || quadUrl !== null));
  const shown = drawn(usable, played);
  // The reel ends on a match nobody has thrown with another held behind it: there is more, and it comes when the match is thrown.
  const last = shown[shown.length - 1];
  const held = shown.length < usable.length && last?.kind === 'match' && !played.has(last.id);

  useEffect(() => {
    const el = more.current;
    if (!el || end !== null || failed || held) return;
    // Ask for more two cards before the reader reaches the end, so the next card is there when they swipe.
    // The feed scrolls inside itself, so "near" is measured against the feed, not the window.
    const near = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void load();
    }, { root: el.closest('.fd'), rootMargin: '200% 0px' });
    near.observe(el);
    return () => near.disconnect();
  }, [load, end, failed, held, cards.length]);

  const less = (card: feed.MixCard): void => {
    report(card.id, { less: true });
    setCards((have) => have.filter((h) => h.id !== card.id));
  };

  return (
    <>
      {shown.map((card, at) => mixCard(card, {
        quadUrl, saidLine, renderNews, onLess: () => less(card), onPlayed: () => setPlayed((have) => new Set(have).add(card.id)), tag: at === 0 ? firstTag : undefined,
      }))}
      {end === null && !failed && !held ? <div ref={more} className="fd-more-mark" aria-hidden="true" /> : null}
      {failed ? (
        <Card room="feed" kind="retry" style={NIGHT} scene={<QuietScene />}>
          <h2 className="fd-line">The rest did not load.</h2>
          <button type="button" className="fd-key" onClick={() => void load()}>
            Try again
          </button>
        </Card>
      ) : null}
      {end !== null && !held ? (
        <Card room="feed" kind="end" style={NIGHT} word="Tomorrow" scene={<QuietScene tomorrow />}>
          <h2 className="fd-line">That&apos;s everything for today.</h2>
          {end ? <p className="fd-sub">A new day starts {until(end, now)}</p> : null}
        </Card>
      ) : null}
    </>
  );
}
