'use client';

// apps/web — the feed (docs/FEED.md): what the campus did since you last looked. Art first
// (docs/DESIGN.md): every card is one stage in the color of the game it is about, led by the players'
// own avatars or the item, with one line under it. The feed is public to a campus; a card names
// players by handle. The last card says you are caught up, which is true: reaching it is what moves
// the start of the next catch-up.
import './feed.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { feed, platform } from '@quad/core';
import { api, useApi } from './api';
import { campusOf } from './daily';
import { Mix } from './feed-mix';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import type { RoomKey } from './rooms';
import { Gate, roomStyle } from './ui';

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
export function lineOf(card: Exclude<feed.FeedCard, feed.TodayCard>): string {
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
};

function Today({ card, campus }: { readonly card: feed.TodayCard; readonly campus: string | null }): ReactElement {
  const href = card.daily === 'off' ? '/' : campus ? `/daily?campus=${campus}` : '/daily';
  return (
    <article className="fd-card fd-today" data-state={card.daily} style={roomStyle('daily')}>
      <div className="fd-art" aria-hidden="true">
        <ol className="fd-five">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} />
          ))}
        </ol>
        {card.daily === 'done' ? (
          <span className="fd-stamp">Done</span>
        ) : null}
      </div>
      {card.streak > 0 ? (
        <p className="fd-big">
          Day {card.streak.toLocaleString('en-US')}
        </p>
      ) : null}
      <h2 className="fd-line">{card.daily === 'done' ? "Today's five are done." : card.daily === 'open' ? "Today's five are up." : 'See what is on today.'}</h2>
      {card.daily === 'done' ? null : (
        <Link className="fd-key" href={href}>
          {card.daily === 'open' ? 'Play' : 'Open the arcade'}
        </Link>
      )}
    </article>
  );
}

function People({ people, count }: { readonly people: readonly platform.PlayerCard[]; readonly count: number }): ReactElement {
  const more = count - people.length;
  return (
    <div className="fd-people">
      {people.map((p) => (
        <Avatar key={p.handle} card={p} size={96} />
      ))}
      {more > 0 ? <span className="fd-more">+{more.toLocaleString('en-US')}</span> : null}
    </div>
  );
}

/** What a card of news shows: its art, its one line and how long ago. */
export function News({ card, now, campus = null }: { readonly card: feed.NewsCard; readonly now: number; /** A visitor's campus, kept on the link so the room they land in knows it. */ readonly campus?: string | null }): ReactElement {
  const to = ROOM_OF[card.kind].href;
  const href = to !== null && campus && card.kind === 'daily.finished' ? `${to}?campus=${campus}` : to;
  return (
    <>
      <div className="fd-art" aria-hidden="true">
        {card.kind === 'knockout.rps' ? (
          <div className="fd-versus">
            <Avatar card={card.winner} size={128} />
            <span className="fd-out">
              <Avatar card={card.loser} size={96} />
              <span className="fd-stamp">Out</span>
            </span>
          </div>
        ) : null}
        {card.kind === 'drop.claimed' ? (
          <div className="fd-found">
            {card.drop.item ? (
              <span className="fd-plinth">
                <ItemArt art={card.drop.item.art} />
              </span>
            ) : null}
            <People people={card.people} count={card.count} />
          </div>
        ) : null}
        {card.kind === 'daily.finished' || card.kind === 'quick.won' ? <People people={card.people} count={card.count} /> : null}
      </div>
      <h2 className="fd-line">
        {href === null ? lineOf(card) : <Link href={href}>{lineOf(card)}</Link>}
      </h2>
      <p className="fd-when">
        <time dateTime={card.at}>{ago(card.at, now)}</time>
      </p>
    </>
  );
}

function Card({ card, now, campus }: { readonly card: feed.NewsCard; readonly now: number; readonly campus: string | null }): ReactElement {
  return (
    <article className="fd-card" data-kind={card.kind} data-close={card.closeness} style={roomStyle(ROOM_OF[card.kind].room)}>
      <News card={card} now={now} campus={campus} />
    </article>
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
    <section ref={ref} className="fd-card fd-end" style={roomStyle('feed')}>
      <div className="fd-art" aria-hidden="true">
        <Sprite name="check" size="100%" />
      </div>
      <h2 className="fd-line">{quiet ? 'Nothing new yet.' : "You're caught up."}</h2>
      {children}
    </section>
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

/** One reader's feed. It is mounted afresh when the reader changes, so nothing of the last one is left on screen. */
function Reading({ signedIn, campus, quadUrl }: { readonly signedIn: boolean; readonly campus: string | null; readonly quadUrl: string | null }): ReactElement {
  const loaded = useApi<feed.FeedResponse>(`/api/v1/feed${!signedIn && campus ? `?campus=${campus}` : ''}`);
  const [now] = useState(() => Date.now());
  const data = loaded.data ?? null;
  const visitor = signedIn ? null : campus;
  return (
    // A visitor whose link names no campus has no feed to read: there is no default campus.
    <Gate loading={loaded.data === undefined && loaded.status !== 404} error={loaded.status === 404 ? '' : loaded.error} signedOut={!signedIn && loaded.status === 404}>
      {data ? (
        <>
          {data.cards.map((card) => (card.kind === 'today' ? <Today key={card.id} card={card} campus={visitor} /> : <Card key={card.id} card={card} now={now} campus={visitor} />))}
          <CaughtUp signedIn={signedIn} quiet={data.cards.length <= 1} until={data.until}>
            {data.hidden === null || data.tailor === null ? null : <Settings hidden={data.hidden} tailor={data.tailor} />}
          </CaughtUp>
          {signedIn ? (
            <Mix quadUrl={quadUrl} renderNews={(news) => <News card={news} now={now} />} newsRoom={(news) => ROOM_OF[news.kind].room} />
          ) : (
            <section className="fd-card fd-join" style={roomStyle('account')}>
              <div className="fd-art" aria-hidden="true">
                <Sprite name="pad" size={96} />
              </div>
              <h2 className="fd-line">Keep scrolling with an account.</h2>
              <Link className="fd-key" href="/signin?next=/feed">
                Sign in
              </Link>
            </section>
          )}
        </>
      ) : null}
    </Gate>
  );
}

/** One push of a wheel or trackpad turns one card; pushes inside this time belong to the same turn. */
const WHEEL_MS = 600;

/**
 * The height left for the feed between the bar above it and the tab bar below (phones), kept in
 * `--fd-h`. The feed is one card to a screen, so it has to know the screen it has.
 */
function useScreen(): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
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
    // A swipe stops on the next card by itself. A mouse wheel or trackpad moves in small steps that
    // would fall back to the same card, so one push of the wheel is one card.
    let turning = 0;
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 8 || event.timeStamp - turning < WHEEL_MS) return;
      turning = event.timeStamp;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollBy({ top: Math.sign(event.deltaY) * el.clientHeight, behavior: calm ? 'auto' : 'smooth' });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('resize', fit);
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  return ref;
}

export function FeedRoom({ quadUrl = null }: { /** Where Quad is played, when it is open. */ readonly quadUrl?: string | null }): ReactElement {
  const { player } = usePlayer();
  const campus = campusOf(useSearchParams().toString());
  const screen = useScreen();
  return (
    // One card to a screen: the feed scrolls inside itself and stops on every card.
    <div ref={screen} className="ac-room fd" style={roomStyle('feed')} role="region" aria-label="Feed" tabIndex={0}>
      <h1 className="ac-sr">Feed</h1>
      {/* Wait until we know who is looking, so a signed-in player never sees a visitor's feed flash by. */}
      {player === undefined ? (
        <Gate loading error="">
          {null}
        </Gate>
      ) : (
        <Reading key={player ? `@${player.card.handle}:${player.university.slug}` : 'visitor'} signedIn={Boolean(player)} campus={campus} quadUrl={quadUrl} />
      )}
    </div>
  );
}
