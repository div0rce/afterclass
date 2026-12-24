'use client';

// apps/web — the feed (docs/FEED.md): what the campus did since you last looked, one card to a
// screen. Art first (docs/DESIGN.md): every card is a scene in the color of the game it is about,
// with the players it names drawn into it, one line under it and one thing to press. The feed is
// public to a campus; a card names players by handle. The card that says you are caught up is true:
// reaching it is what moves the start of the next catch-up.
import './feed.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { feed as rules, type feed, type platform } from '@quad/core';
import { api, useApi } from './api';
import { campusOf } from './daily';
import { COVERS } from './covers';
import { DropScene, FinishedScene, JoinScene, KnockoutScene, QuietScene, TodayScene, WonScene } from './feed-art';
import { Card, NIGHT, ReportPlayer } from './feed-card';
import { Mix, type NewsFrame } from './feed-mix';
import { backedLine, SaidSplit, useSaid } from './feed-said';
import { Standing, Stored, standingShort } from './feed-stored';
import { Sponsored } from './feed-sponsor';
import { ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import type { RoomKey } from './rooms';
import { useReport } from './social';

/** "@ana, @ben and 4 more": the people a card names, and how many it does not. `count` is everyone. */
export function namesLine(people: readonly Pick<platform.PlayerCard, 'handle'>[], count: number): string {
  const names = people.map((p) => `@${p.handle}`);
  const more = Math.max(0, count - names.length);
  if (more > 0) return `${names.join(', ')} and ${more.toLocaleString('en-US')} more`;
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** How long ago, in the fewest words: "now", "5m", "3h", "2d". */
export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}

/** The one line under a card's art. */
export function lineOf(card: feed.NewsCard): string {
  if (card.kind === 'knockout.rps') return `@${card.winner.handle} knocked out @${card.loser.handle} in round ${card.round}`;
  if (card.kind === 'quick.won') {
    const some = (count: number): string => (count === 1 ? 'a quick match' : `${count.toLocaleString('en-US')} quick matches`);
    if (!card.you) return `${namesLine(card.people, card.count)} won ${card.matches === 1 ? 'a quick match' : 'quick matches'}`;
    if (card.you.won === 0) return `You lost ${some(card.matches)}`;
    if (card.you.lost === 0) return `You won ${some(card.matches)}`;
    return `You won ${card.you.won.toLocaleString('en-US')} of ${card.matches.toLocaleString('en-US')} quick matches`;
  }
  if (card.kind === 'drop.claimed') return `${namesLine(card.people, card.count)} found ${card.drop.name}`;
  return `${namesLine(card.people, card.count)} finished the daily five`;
}

/** The room a card borrows its color from, and where tapping it goes. */
export const ROOM_OF: Readonly<Record<feed.FeedCard['kind'], { readonly room: RoomKey; /** Null: the card leads nowhere, it is played in the feed. */ readonly href: string | null }>> = {
  today: { room: 'daily', href: '/daily' },
  'daily.finished': { room: 'daily', href: '/daily' },
  'drop.claimed': { room: 'drop', href: '/locker' },
  'knockout.rps': { room: 'rps', href: '/rps' },
  'quick.won': { room: 'rps', href: null },
  settled: { room: 'daily', href: '/daily' },
  said: { room: 'daily', href: '/daily' },
  added: { room: 'daily', href: '/daily' },
  shared: { room: 'daily', href: '/daily' },
  territory: { room: 'games', href: null },
  stamped: { room: 'room', href: '/room' },
  result: { room: 'games', href: null },
  hunt: { room: 'hunt', href: '/hunt' },
  standing: { room: 'guilds', href: '/guilds' },
  event: { room: 'events', href: '/events' },
  note: { room: 'feed', href: null },
};

/** "yesterday", or "on Dec 18" when the campus skipped days and the latest settled day is older. */
export function whenLine(card: { readonly day: string; readonly yesterday: boolean }): string {
  if (card.yesterday) return 'yesterday';
  return `on ${new Date(`${card.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** "Top 12% on campus" / "4th of 31" said short, from the settled day's stored rank. */
export function settledLine(card: Pick<feed.SettledCard, 'rank' | 'topPercent' | 'players' | 'day' | 'yesterday'>): string {
  if (card.rank === 1) return `You topped the campus ${whenLine(card)}`;
  if (card.topPercent !== null) return `Top ${card.topPercent.toLocaleString('en-US')}% on campus ${whenLine(card)}`;
  return card.yesterday ? "Yesterday's five are settled" : `The five ${whenLine(card)} are settled`;
}

/** "You were 1 of 3 who said Annex": the reader's rarest scored answer. Empty when none scored. */
export function rareLine(card: Pick<feed.SettledCard, 'rare'>): string {
  if (!card.rare) return '';
  return card.rare.count === 1 ? `Only you said ${card.rare.answer}` : `You were 1 of ${card.rare.count.toLocaleString('en-US')} who said ${card.rare.answer}`;
}

/** "You beat 4 of 6 friends". Empty when no friend played. */
export function friendsLine(card: Pick<feed.SettledCard, 'friends'>): string {
  if (!card.friends) return '';
  const { beat, of } = card.friends;
  return `You beat ${beat.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} ${of === 1 ? 'friend' : 'friends'}`;
}

/** "Top 9%" / "#4": the reader's place, short enough for a tag on the scene. */
export function placeTag(card: Pick<feed.SettledCard, 'rank' | 'topPercent'>): string {
  if (card.rank === 1) return '#1';
  if (card.topPercent !== null) return `Top ${card.topPercent.toLocaleString('en-US')}%`;
  return card.rank === null ? '' : `#${card.rank.toLocaleString('en-US')}`;
}

/** "#4 of 31 players". Empty when the day stored no rank. */
export function placeLine(card: Pick<feed.SettledCard, 'rank' | 'players'>): string {
  if (card.rank === null) return '';
  return `#${card.rank.toLocaleString('en-US')} of ${card.players.toLocaleString('en-US')} ${card.players === 1 ? 'player' : 'players'}`;
}

/** "Ends in 3 days" / "Ends today" / "Ends in 5h", from the game's stored end. Empty when it has none or it has passed. */
export function endsLine(endsAt: string | null, now: number): string {
  if (!endsAt) return '';
  const hours = (Date.parse(endsAt) - now) / 3_600_000;
  if (!(hours > 0)) return '';
  if (hours < 1) return 'Ends within the hour';
  if (hours < 24) return `Ends in ${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  return `Ends in ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** This week's game, as the feed's page hands it over: only a game that can be played now. */
export interface WeekGame {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly url: string;
  readonly endsAt: string | null;
}

const POINT_TIER = (p: number): string => (p >= 70 ? 'top' : p >= 40 ? 'mid' : p > 0 ? 'low' : 'none');

/** The five tiles of one game, each with its points. */
function Tiles({ points }: { readonly points: readonly number[] }): ReactElement {
  return (
    <ol className="fd-tiles" aria-label="Points for each prompt">
      {points.map((p, i) => (
        <li key={i} data-tier={POINT_TIER(p)}>
          {p.toLocaleString('en-US')}
        </li>
      ))}
    </ol>
  );
}


function Today({ card, campus }: { readonly card: feed.TodayCard; readonly campus: string | null }): ReactElement {
  const href = card.daily === 'off' ? '/arcade' : campus ? `/daily?campus=${campus}` : '/daily';
  const done = card.daily === 'done';
  return (
    <Card
      room="daily"
      kind="today"
      data-state={card.daily}
      word="Daily"
      scene={
        <>
          <TodayScene done={done} points={card.result?.points ?? null} />
          {card.streak > 0 ? (
            <span className="fd-tag">
              <Sprite name="flame" size={20} />
              Day {card.streak.toLocaleString('en-US')}
            </span>
          ) : null}
        </>
      }
    >
      <h2 className="fd-line">{done ? "Today's five are done." : card.daily === 'open' ? "Today's five are up." : 'See what is on today.'}</h2>
      {done && card.result ? <p className="fd-sub">{card.result.score.toLocaleString('en-US')} so far. It settles at midnight.</p> : card.daily === 'open' && card.streak > 0 ? <p className="fd-sub">Day {card.streak.toLocaleString('en-US')} of your streak.</p> : null}
      {done ? null : (
        <Link className="fd-key" href={href}>
          {card.daily === 'open' ? 'Play' : 'Open the arcade'}
        </Link>
      )}
    </Card>
  );
}

/** The settled card's small line: who the reader beat, on which day when it was not yesterday; else the day's line or the place. */
export function settledSub(card: feed.SettledCard, rare: boolean): string {
  const friends = friendsLine(card);
  if (friends) return card.yesterday ? friends : `${friends} ${whenLine(card)}`;
  return rare ? settledLine(card) : placeLine(card);
}

/**
 * Yesterday's game on the full count: the score is the art. The line is what made it the reader's
 * own (their rarest answer), the small line is who they beat; the place rides on the scene.
 */
function Settled({ card }: { readonly card: feed.SettledCard }): ReactElement {
  const rare = rareLine(card);
  const sub = settledSub(card, rare !== '');
  return (
    <Card
      room="daily"
      kind="settled"
      sceneRead
      scene={
        <>
          <div className="fd-score">
            <p className="fd-num">{card.score.toLocaleString('en-US')}</p>
            <Tiles points={card.points} />
          </div>
          {rare && placeTag(card) ? <span className="fd-tag">{placeTag(card)}</span> : null}
        </>
      }
    >
      <h2 className="fd-line">{rare || settledLine(card)}</h2>
      {sub ? <p className="fd-sub">{sub}</p> : null}
      <Link className="fd-key" href="/daily">
        See the answers
      </Link>
    </Card>
  );
}

/** "31 players yesterday, 2 more answers": who a split counts, from the stored day. */
export function saidLine(card: feed.SaidCard): string {
  const n = (v: number): string => v.toLocaleString('en-US');
  return `${n(card.players)} ${card.players === 1 ? 'player' : 'players'} ${whenLine(card)}${card.more > 0 ? `, ${n(card.more)} more ${card.more === 1 ? 'answer' : 'answers'}` : ''}`;
}

/** What the campus said: one bar for each answer, as long as its share, and a key to upvote one. */
function Said({ card, signedIn }: { readonly card: feed.SaidCard; readonly signedIn: boolean }): ReactElement {
  const said = useSaid(card);
  return (
    <Card room="daily" kind="said" word="Said" sceneRead scene={<SaidSplit said={said} canVote={signedIn} />}>
      <h2 className="fd-line">{card.prompt}</h2>
      <p className="fd-sub" aria-live="polite">
        {said.failed ? 'That did not save. Tap again.' : backedLine(said.split, said.mine) ?? saidLine(card)}
      </p>
    </Card>
  );
}

/** This week's game, on its own cover. */
function Week({ game, now, crew = null }: { readonly game: WeekGame; readonly now: number; /** The reader's crew on this week's board. */ readonly crew?: feed.StandingCard | null }): ReactElement | null {
  const cover = COVERS[game.id];
  if (!cover) return null;
  // Days to the end, then where the reader's crew stands: the two things the week is about.
  const ends = [endsLine(game.endsAt, now), crew ? standingShort(crew) : ''].filter(Boolean).join('. ');
  return (
    <Card room="games" kind="week" style={{ '--room': cover.color, '--room-ink': cover.ink ?? '#fff' } as CSSProperties} scene={<span className="fd-cover"><cover.Art /></span>}>
      <h2 className="fd-line">{game.tagline}</h2>
      {ends ? <p className="fd-sub">{ends}</p> : null}
      <a className="fd-key" href={game.url}>
        Play {game.name}
      </a>
    </Card>
  );
}

/** The scene, the word behind it and the players of one card of news. */
function newsParts(card: feed.NewsCard): { readonly word: string; readonly scene: ReactElement; readonly people: readonly platform.PlayerCard[] } {
  if (card.kind === 'knockout.rps') return { word: `Round ${card.round}`, scene: <KnockoutScene winner={card.winner} loser={card.loser} />, people: [card.winner, card.loser] };
  if (card.kind === 'drop.claimed') {
    return { word: 'Found', scene: <DropScene people={card.people} count={card.count}>{card.drop.item ? <ItemArt art={card.drop.item.art} /> : null}</DropScene>, people: card.people };
  }
  if (card.kind === 'quick.won') return { word: card.you ? 'You' : 'Won', scene: <WonScene people={card.people} count={card.count} />, people: card.people };
  return { word: 'Five', scene: <FinishedScene people={card.people} count={card.count} />, people: card.people };
}

/** A card of news: its scene, its one line and how long ago. `frame` is the card it is drawn in. */
export function News({ card, now, campus = null, frame }: { readonly card: feed.NewsCard; readonly now: number; /** A visitor's campus, kept on the link so the room they land in knows it. */ readonly campus?: string | null; readonly frame?: NewsFrame }): ReactElement {
  const to = ROOM_OF[card.kind].href;
  const href = to !== null && campus && card.kind === 'daily.finished' ? `${to}?campus=${campus}` : to;
  const parts = newsParts(card);
  const room = ROOM_OF[card.kind].room;
  const info = (
    <>
      <h2 className="fd-line">
        {href === null ? lineOf(card) : (
          <Link href={href} data-done>
            {lineOf(card)}
          </Link>
        )}
      </h2>
      <p className="fd-sub">
        <time dateTime={card.at}>{ago(card.at, now)}</time>
      </p>
    </>
  );
  if (frame) return frame({ room, ...parts, children: info });
  return (
    <Card room={room} kind={card.kind} data-close={card.closeness} {...parts}>
      {info}
    </Card>
  );
}

/** The end of the catch-up. Seeing it is what "caught up" means, so that is when the server is told. */
function CaughtUp({ signedIn, quiet, until, children }: { readonly signedIn: boolean; readonly quiet: boolean; /** The end of what this feed covered. */ readonly until: string; /** The reader's feed settings, on the card they have just reached. */ readonly children?: ReactNode }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !signedIn) return;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      void api('POST', '/api/v1/feed/seen', { until });
    }, { threshold: 0.6 });
    seen.observe(el);
    return () => seen.disconnect();
  }, [signedIn, until]);
  return (
    <Card cardRef={ref} room="feed" kind="caught" style={NIGHT} scene={<QuietScene />}>
      <h2 className="fd-line">{quiet ? 'Nothing new yet.' : "You're caught up."}</h2>
      {children}
    </Card>
  );
}

/** One of the reader's own switches. `label` says what is true when it is on. */
function Switch({ name, on, label }: { readonly name: keyof feed.FeedPrefs; readonly on: boolean; readonly label: string }): ReactElement {
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false);
  const flip = async (): Promise<void> => {
    setBusy(true);
    const res = await api<feed.FeedPrefs>('PUT', '/api/v1/feed/me', { [name]: !value });
    setBusy(false);
    if (res.ok && res.data) setValue(res.data[name]);
  };
  return (
    <button type="button" className="fd-hide" role="switch" aria-checked={value} disabled={busy} onClick={() => void flip()}>
      <span className="fd-knob" aria-hidden="true" />
      {label}
    </button>
  );
}

/** The reader's feed settings, folded away on the card they have just reached. */
function Settings({ hidden, tailor }: { readonly hidden: boolean; readonly tailor: boolean }): ReactElement {
  const [reset, setReset] = useState(false);
  const clear = async (): Promise<void> => {
    const res = await api('POST', '/api/v1/feed/reset', {});
    if (res.ok) setReset(true);
  };
  return (
    <details className="fd-set">
      <summary>Feed settings</summary>
      <Switch name="hidden" on={hidden} label="Hide me from the feed" />
      <Switch name="tailor" on={tailor} label="Tailor my feed to what I play" />
      <button type="button" className="fd-reset" disabled={reset} onClick={() => void clear()}>
        {reset ? 'Feed reset' : 'Reset my feed'}
      </button>
    </details>
  );
}

/** A card standing in while the feed loads: the frame of a card, with nothing on it yet. */
function Waiting(): ReactElement {
  return (
    <Card room="feed" kind="waiting" style={NIGHT} scene={null} aria-busy="true">
      <p className="ac-sr" role="status">
        Loading the feed
      </p>
      <span className="fd-ghost" />
      <span className="fd-ghost fd-ghost--key" />
    </Card>
  );
}

/** One reader's feed. It is mounted afresh when the reader changes, so nothing of the last one is left on screen. */
function Reading({ signedIn, campus, quadUrl, week }: { readonly signedIn: boolean; readonly campus: string | null; readonly quadUrl: string | null; readonly week: WeekGame | null }): ReactElement {
  const loaded = useApi<feed.FeedResponse>(`/api/v1/feed${!signedIn && campus ? `?campus=${campus}` : ''}`);
  const [now] = useState(() => Date.now());
  const data = loaded.data ?? null;
  const visitor = signedIn ? null : campus;
  // A visitor whose link names no campus has no feed to read: there is no default campus.
  if (!signedIn && loaded.status === 404) {
    return (
      <Card room="account" kind="join" word="Afterclass" scene={<JoinScene />}>
        <h2 className="fd-line">Sign in to read your campus.</h2>
        <Link className="fd-key" href="/signin?next=/feed">
          Sign in
        </Link>
      </Card>
    );
  }
  if (loaded.data === undefined) return <Waiting />;
  if (!data) {
    return (
      <Card room="feed" kind="retry" style={NIGHT} scene={<QuietScene />}>
        <h2 className="fd-line">The feed did not load.</h2>
        <button type="button" className="fd-key" onClick={() => window.location.reload()}>
          Try again
        </button>
      </Card>
    );
  }
  const [first, ...rest] = data.cards;
  // The API's order stands: what happened to the reader, then what the campus is told, then the news.
  const stored = rest.filter(rules.isStoredCard);
  const mine = (c: feed.StoredCard): boolean => (rules.YOURS_KINDS as readonly string[]).includes(c.kind);
  const yours = stored.filter(mine);
  const told = stored.filter((c) => !mine(c));
  const news = rest.filter((c): c is feed.NewsCard => c.kind !== 'today' && !rules.isStoredCard(c));
  const draw = (card: feed.StoredCard): ReactElement | null =>
    card.kind === 'settled' ? (
      <Settled key={card.id} card={card} />
    ) : card.kind === 'said' ? (
      <Said key={card.id} card={card} signedIn={signedIn} />
    ) : card.kind === 'standing' ? (
      // This week's card carries the crew's standing; on its own only when no game of the week is on.
      week && week.id === card.gameId ? null : <Standing key={card.id} card={card} />
    ) : (
      <Stored key={card.id} card={card} quadUrl={quadUrl} campus={visitor} />
    );
  const crew = stored.find((c): c is feed.StandingCard => c.kind === 'standing') ?? null;
  // The catch-up in the order it is drawn. The sponsored card takes slot 4 (§11) when there are three before it.
  const before: ReactElement[] = [
    ...(first?.kind === 'today' ? [<Today key="today" card={first} campus={visitor} />] : []),
    ...yours.map(draw),
    ...(week ? [<Week key="week" game={week} now={now} crew={crew} />] : []),
    ...told.map(draw),
    ...news.map((card) => <News key={card.id} card={card} now={now} campus={visitor} />),
  ].filter((el): el is ReactElement => el !== null);
  const place = data.sponsored ? rules.catchUpPlace(before.length) : null;
  if (data.sponsored && place !== null) before.splice(place, 0, <Sponsored key={data.sponsored.id} card={data.sponsored} />);
  return (
    <>
      {before}
      <CaughtUp signedIn={signedIn} quiet={news.length === 0 && stored.length === 0} until={data.until}>
        {data.hidden === null || data.tailor === null ? null : <Settings hidden={data.hidden} tailor={data.tailor} />}
      </CaughtUp>
      {signedIn ? (
        <Mix quadUrl={quadUrl} saidLine={saidLine} renderNews={(card, frame) => <News key={card.id} card={card} now={now} frame={frame} />} />
      ) : (
        <Card room="account" kind="join" word="Play" scene={<JoinScene />}>
          <h2 className="fd-line">Keep scrolling with an account.</h2>
          <Link className="fd-key" href="/signin?next=/feed">
            Sign in
          </Link>
        </Card>
      )}
    </>
  );
}

/** One push of a wheel or trackpad turns one card; pushes inside this time belong to the same turn. */
const WHEEL_MS = 600;
/** A finger that travelled this far meant to turn the card. */
const FLICK_PX = 48;
/** How long the reel is given to settle by itself after a finger lifts. */
const FLICK_SETTLE_MS = 360;

/**
 * The reel: the height left for the feed between the bar above it and the tab bar below (phones),
 * kept in `--fd-h`, and one card to a turn of the wheel or a press of a key. A swipe needs no help:
 * the scroll stops on every card by itself.
 */
function useReel(): { readonly ref: RefObject<HTMLDivElement | null>; readonly turn: (by: 1 | -1) => void; readonly at: { readonly first: boolean; readonly last: boolean } } {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ first: true, last: false });
  const turn = useCallback((by: 1 | -1): void => {
    const el = ref.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ top: by * el.clientHeight, behavior: calm ? 'auto' : 'smooth' });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = (): void => {
      const tabs = document.querySelector<HTMLElement>('.ac-tabs');
      const below = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.offsetHeight : 0;
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty('--fd-h', `${Math.max(320, window.innerHeight - top - below)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    const where = (): void => setAt({ first: el.scrollTop < 8, last: el.scrollTop + el.clientHeight > el.scrollHeight - 8 });
    where();
    el.addEventListener('scroll', where, { passive: true });
    // The cards arrive after the reel does, and the last card changes as more load.
    const grown = new MutationObserver(where);
    grown.observe(el, { childList: true });
    // A mouse wheel or trackpad moves in small steps that would fall back to the same card, so one
    // push of the wheel is one card.
    let turning = 0;
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 8 || event.timeStamp - turning < WHEEL_MS) return;
      turning = event.timeStamp;
      turn(event.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    // A swipe stops on the next card by itself. A short flick can fall back to the card it began on;
    // when a finger travelled far enough to mean it and the reel is back where it started, turn it.
    let began: { y: number; card: number } | null = null;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const card = (): number => Math.round(el.scrollTop / Math.max(1, el.clientHeight));
    const touchStart = (event: TouchEvent): void => {
      clearTimeout(settle);
      const touch = event.touches[0];
      began = touch && event.touches.length === 1 ? { y: touch.clientY, card: card() } : null;
    };
    const touchEnd = (event: TouchEvent): void => {
      const touch = event.changedTouches[0];
      const from = began;
      began = null;
      if (!touch || !from) return;
      const dy = touch.clientY - from.y;
      if (Math.abs(dy) < FLICK_PX) return;
      settle = setTimeout(() => {
        if (card() === from.card && Math.abs(el.scrollTop - from.card * el.clientHeight) < 4) turn(dy < 0 ? 1 : -1);
      }, FLICK_SETTLE_MS);
    };
    el.addEventListener('touchstart', touchStart, { passive: true });
    el.addEventListener('touchend', touchEnd, { passive: true });
    const key = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      // Keys pressed inside a control belong to it: a switch takes Space, a list of throws the arrows.
      if (event.target instanceof HTMLElement && event.target !== el && event.target.closest('button, a, input, summary, [role="switch"]') && event.key === ' ') return;
      const by = event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === 'j' || (event.key === ' ' && !event.shiftKey) ? 1 : event.key === 'ArrowUp' || event.key === 'PageUp' || event.key === 'k' || (event.key === ' ' && event.shiftKey) ? -1 : 0;
      if (by === 0) return;
      event.preventDefault();
      turn(by);
    };
    el.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('resize', fit);
      el.removeEventListener('scroll', where);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', touchStart);
      el.removeEventListener('touchend', touchEnd);
      el.removeEventListener('keydown', key);
      clearTimeout(settle);
      grown.disconnect();
    };
  }, [turn]);
  return { ref, turn, at };
}

export function FeedRoom({ quadUrl = null, week = null }: { /** Where Quad is played, when it is open. */ readonly quadUrl?: string | null; /** This week's game, when one can be played now. */ readonly week?: WeekGame | null }): ReactElement {
  const { player } = usePlayer();
  const campus = campusOf(useSearchParams().toString());
  const { ref, turn, at } = useReel();
  const { report, dialog } = useReport();
  const flag = useCallback((handle: string) => report('player', handle, `@${handle}`), [report]);
  return (
    <div className="fd-room">
      {/* One card to a screen: the feed scrolls inside itself and stops on every card. */}
      <div ref={ref} className="fd" role="region" aria-label="Feed" tabIndex={0}>
        <h1 className="ac-sr">Feed</h1>
        {/* Wait until we know who is looking, so a signed-in player never sees a visitor's feed flash by. */}
        <ReportPlayer.Provider value={player ? flag : null}>
          {player === undefined ? <Waiting /> : <Reading key={player ? `@${player.card.handle}:${player.university.slug}` : 'visitor'} signedIn={Boolean(player)} campus={campus} quadUrl={quadUrl} week={week} />}
        </ReportPlayer.Provider>
      </div>
      {dialog}
      {/* On a wide screen there is no swipe: two keys beside the reel turn it. */}
      <div className="fd-turn">
        <button type="button" onClick={() => turn(-1)} disabled={at.first} aria-label="Previous card">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 15l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" onClick={() => turn(1)} disabled={at.last} aria-label="Next card">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
