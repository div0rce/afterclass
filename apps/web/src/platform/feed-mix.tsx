'use client';

// apps/web — the feed's endless mix (docs/FEED.md §7): below "You're caught up" every card is
// something to do. Cards come a few at a time as the reader nears the end. Each card reports how long
// it was on screen and whether its own thing was done, which is all the feed learns from. When there
// is nothing left the scroll says so and stops: it never repeats a card to look endless.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import type { feed } from '@quad/core';
import { api } from './api';
import { Match } from './feed-match';
import { Avatar, Sprite } from './pixels';
import type { RoomKey } from './rooms';
import { GuildEmblem } from './social';
import { roomStyle } from './ui';

/** The room a mix card borrows its color from. */
export const MIX_ROOM: Readonly<Record<feed.MixCard['kind'], RoomKey>> = { pixel: 'games', board: 'scores', earlier: 'feed', crew: 'guilds', match: 'rps' };

const n = (value: number): string => value.toLocaleString('en-US');

/** "3 pixels behind @ben" / "25 pixels ahead of @ben" / "Level with @ben". One unit is said in the singular. */
export function boardLine(card: Pick<feed.BoardMixCard, 'gap' | 'ahead' | 'other' | 'board'>): string {
  if (card.gap === 0) return `Level with @${card.other.handle}`;
  const unit = card.gap === 1 ? card.board.unit.replace(/s$/, '') : card.board.unit;
  return `${n(card.gap)} ${unit} ${card.ahead ? 'ahead of' : 'behind'} @${card.other.handle}`;
}

/** "4 open seats" / "1 open seat". */
export function seatsLine(guild: { readonly members: number; readonly capacity: number }): string {
  const open = Math.max(0, guild.capacity - guild.members);
  return `${n(open)} open ${open === 1 ? 'seat' : 'seats'}`;
}

/** "in 6h" / "in 20m": how long until the campus day turns over. */
export function until(iso: string, now: number): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));
  return minutes >= 60 ? `in ${Math.round(minutes / 60)}h` : `in ${minutes}m`;
}

/** Tell the server what happened to a card. `keepalive` lets it finish when the tap leaves the page. */
function report(id: string, mark: feed.MixMark): void {
  void fetch(`/api/v1/feed/mix/${encodeURIComponent(id)}`, {
    method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(mark),
  }).catch(() => undefined);
}

/**
 * One card's frame: it times itself while at least half of it is on screen, reports once it has
 * been seen for a second and again when it leaves, and carries "Show less".
 */
function Slot({ card, room, onLess, children }: { readonly card: feed.MixCard; readonly room: RoomKey; readonly onLess: () => void; readonly children: ReactNode }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const clock = useRef({ since: 0, total: 0, sent: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const c = clock.current;
    const total = (): number => c.total + (c.since ? performance.now() - c.since : 0);
    const send = (): void => {
      const ms = Math.round(total());
      if (ms >= 1000 && ms > c.sent) {
        c.sent = ms;
        report(card.id, { ms });
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver((entries) => {
      const on = entries.some((e) => e.isIntersecting);
      if (on && !c.since) {
        c.since = performance.now();
        if (c.sent === 0) timer = setTimeout(send, 1000 - Math.min(1000, c.total) + 20);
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
  }, [card.id]);
  // A tap on the card's own thing (anything inside `data-done`) is what "done" means.
  const tapped = (event: MouseEvent<HTMLElement>): void => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-done]')) return;
    const c = clock.current;
    report(card.id, { done: true, ms: Math.round(c.total + (c.since ? performance.now() - c.since : 0)) });
  };
  return (
    <article ref={ref} className="fd-card fd-mix" data-kind={card.kind} style={roomStyle(room)} onClickCapture={tapped}>
      {children}
      <button type="button" className="fd-less" onClick={onLess}>
        Show less
      </button>
    </article>
  );
}

function Body({ card, quadUrl }: { readonly card: feed.MixCard; readonly quadUrl: string | null }): ReactElement | null {
  if (card.kind === 'match') return <Match card={card} onDone={() => report(card.id, { done: true })} />;
  if (card.kind === 'pixel') {
    if (!quadUrl) return null;
    return (
      <>
        <div className="fd-art" aria-hidden="true">
          <ol className="fd-grid">
            {Array.from({ length: 25 }, (_, i) => (
              <li key={i} />
            ))}
          </ol>
        </div>
        <h2 className="fd-line">Your pixel is ready.</h2>
        <a className="fd-key" href={new URL('/canvas', quadUrl).toString()} data-done>
          Place it
        </a>
      </>
    );
  }
  if (card.kind === 'board') {
    return (
      <>
        <div className="fd-art" aria-hidden="true">
          <div className="fd-versus">
            <Avatar card={card.other} size={112} />
            <Sprite name="trophy" size={64} />
          </div>
        </div>
        <p className="fd-big">#{n(card.rank)}</p>
        <h2 className="fd-line">{boardLine(card)}</h2>
        <Link className="fd-key" href="/scores" data-done>
          See the board
        </Link>
      </>
    );
  }
  if (card.kind === 'crew') {
    return (
      <>
        <div className="fd-art" aria-hidden="true">
          <GuildEmblem emblem={card.guild.emblem} size={128} />
        </div>
        <h2 className="fd-line">{card.guild.name}</h2>
        <p className="fd-when">{seatsLine(card.guild)}</p>
        <Link className="fd-key" href={`/guilds/${encodeURIComponent(card.guild.slug)}`} data-done>
          Meet them
        </Link>
      </>
    );
  }
  return null;
}

/**
 * The scroll below the line. `renderNews` draws a card of news the way the catch-up does, so
 * "Earlier this week" looks like what it is.
 */
export function Mix({ quadUrl, renderNews, newsRoom }: {
  readonly quadUrl: string | null;
  readonly renderNews: (news: feed.NewsCard) => ReactElement;
  readonly newsRoom: (news: feed.NewsCard) => RoomKey;
}): ReactElement {
  const [cards, setCards] = useState<readonly feed.MixCard[]>([]);
  const [end, setEnd] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const next = useRef<number | undefined>(undefined);
  const busy = useRef(false);
  const more = useRef<HTMLDivElement>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    const res = await api<feed.MixResponse>('GET', `/api/v1/feed/mix${next.current === undefined ? '' : `?from=${next.current}`}`);
    busy.current = false;
    if (!res.ok || !res.data) {
      setFailed(true);
      return;
    }
    const data = res.data;
    setFailed(false);
    setCards((have) => [...have, ...data.cards.filter((c) => !have.some((h) => h.id === c.id))]);
    if (data.next === null) setEnd(data.opensAt ?? '');
    else next.current = data.next;
  }, []);

  useEffect(() => {
    const el = more.current;
    if (!el || end !== null || failed) return;
    // Ask for more two cards before the reader reaches the end, so the next card is there when they swipe.
    // The feed scrolls inside itself, so "near" is measured against the feed, not the window.
    const near = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void load();
    }, { root: el.closest('.fd'), rootMargin: '200% 0px' });
    near.observe(el);
    return () => near.disconnect();
  }, [load, end, failed, cards.length]);

  const less = (card: feed.MixCard): void => {
    report(card.id, { less: true });
    setCards((have) => have.filter((h) => h.id !== card.id));
  };

  return (
    <>
      {cards.map((card) =>
        card.kind === 'earlier' ? (
          <Slot key={card.id} card={card} room={newsRoom(card.news)} onLess={() => less(card)}>
            <div className="fd-earlier" data-done>
              <p className="fd-tag">Earlier</p>
              {renderNews(card.news)}
            </div>
          </Slot>
        ) : card.kind === 'pixel' && !quadUrl ? null : (
          <Slot key={card.id} card={card} room={MIX_ROOM[card.kind]} onLess={() => less(card)}>
            <Body card={card} quadUrl={quadUrl} />
          </Slot>
        ),
      )}
      {end === null && !failed ? <div ref={more} className="fd-more-mark" aria-hidden="true" /> : null}
      {failed ? (
        <button type="button" className="fd-key fd-retry" onClick={() => void load()}>
          Try again
        </button>
      ) : null}
      {end !== null ? (
        <section className="fd-card fd-end" style={roomStyle('feed')}>
          <div className="fd-art" aria-hidden="true">
            <Sprite name="clock" size="100%" />
          </div>
          <h2 className="fd-line">That&apos;s everything for today.</h2>
          {end ? <p className="fd-when">A new day starts {until(end, now)}</p> : null}
        </section>
      ) : null}
    </>
  );
}
