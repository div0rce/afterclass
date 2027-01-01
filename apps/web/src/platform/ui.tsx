'use client';

// apps/web — the few building blocks every Afterclass room is made of.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { Avatar, Sprite, type SpriteName } from './pixels';
import { ROOMS, type RoomKey } from './rooms';
import { isCounter } from './shop-counters';
import { ShopRow } from './shop-row';
import { Bones, type Shape } from './bones';

export function roomStyle(room: RoomKey): CSSProperties {
  return { '--room': ROOMS[room].color, '--room-ink': ROOMS[room].ink } as CSSProperties;
}

/** A room: its marquee (the one loud thing on the page) and whatever happens inside. */
export function Room({
  room,
  title,
  lede,
  icon,
  how,
  aside,
  children,
}: {
  readonly room: RoomKey;
  readonly title?: string;
  readonly lede?: ReactNode;
  readonly icon?: SpriteName;
  /** The room's how-to (howto.tsx): its "?" key sits in the marquee's corner. */
  readonly how?: ReactNode;
  /** Sits in the marquee, opposite the title (a balance, a primary action). */
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}): ReactElement {
  const heading = title ?? ROOMS[room].label;
  return (
    <div className="ac-room" style={roomStyle(room)}>
      {isCounter(room) ? <ShopRow here={room} /> : null}
      <title>{`${heading} · Afterclass`}</title>
      <header className="ac-marquee">
        <Sprite name={icon ?? ROOMS[room].icon} size="100%" className="ac-marquee-art" />
        <div className={how ? 'ac-marquee-text ac-marquee-text--how' : 'ac-marquee-text'}>
          <h1 {...(heading.length > 10 ? { 'data-long': '' } : {})}>{heading}</h1>
          {lede ? <p>{lede}</p> : null}
        </div>
        {aside ? <div className="ac-marquee-aside">{aside}</div> : null}
        {how ? <div className="ac-marquee-how">{how}</div> : null}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, action, children }: { readonly title?: string; readonly action?: ReactNode; readonly children: ReactNode }): ReactElement {
  return (
    <section className="ac-section">
      {title || action ? (
        <div className="ac-section-head">
          {title ? <h2>{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Tickets({ amount, sign = false }: { readonly amount: number; readonly sign?: boolean }): ReactElement {
  const text = `${sign && amount > 0 ? '+' : ''}${amount.toLocaleString('en-US')}`;
  return (
    <span className="ac-tix">
      <Sprite name="ticket" size={16} />
      <span>{text}</span>
      <span className="ac-sr"> tickets</span>
    </span>
  );
}

/** A player, wherever one is mentioned: avatar, username, title and guild tag. */
export function PlayerChip({
  card,
  size = 40,
  link = true,
  sub,
}: {
  readonly card: platform.PlayerCard;
  readonly size?: number;
  readonly link?: boolean;
  /** A second line (rank detail, "wants to be friends"...). Defaults to the equipped title. */
  readonly sub?: ReactNode;
}): ReactElement {
  const second = sub ?? card.title;
  const inner = (
    <>
      <Avatar card={card} size={size} />
      <span className="ac-player-text">
        <span className="ac-player-name">
          <span>{card.displayName ?? `@${card.handle}`}</span>
          {card.guildTag ? <span className="ac-tag" title={`Crew tag: ${card.guildTag}`}>{card.guildTag}</span> : null}
        </span>
        {card.displayName || second ? (
          <span className="ac-player-sub">
            {card.displayName ? `@${card.handle}` : null}
            {card.displayName && second ? ' · ' : null}
            {second}
          </span>
        ) : null}
      </span>
    </>
  );
  return link ? (
    <Link className="ac-player" href={`/u/${encodeURIComponent(card.handle)}`}>
      {inner}
    </Link>
  ) : (
    <span className="ac-player">{inner}</span>
  );
}

/** An empty room is an invitation: say what goes here and how to start. */
export function Empty({ icon, title, children, action }: { readonly icon: SpriteName; readonly title: string; readonly children?: ReactNode; readonly action?: ReactNode }): ReactElement {
  return (
    <div className="ac-empty">
      <Sprite name={icon} size={44} />
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

/** A line that reports what just happened (read out by screen readers). */
export function Notice({ tone = 'info', children }: { readonly tone?: 'info' | 'good' | 'bad'; readonly children: ReactNode }): ReactElement {
  return (
    <p className={`ac-notice ac-notice--${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

export function Pills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly value: T; readonly label: string; readonly count?: number }>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}): ReactElement {
  return (
    <div className="ac-pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="ac-pill" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count ? <span className="ac-pill-count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Loading, failed, or signed out: the three states every room shares before it can show anything. */
export function Gate({
  loading,
  error,
  signedOut,
  bones,
  children,
}: {
  readonly loading: boolean;
  readonly error?: string;
  /** True when the room needs an account and nobody is signed in. */
  readonly signedOut?: boolean;
  /** The shapes of a part of a page while it loads (platform/bones.tsx). Without them the whole page's are drawn. */
  readonly bones?: Shape;
  readonly children: ReactNode;
}): ReactElement {
  if (signedOut) {
    return (
      <Empty icon="person" title="Sign in to open this room" action={<SignInLink />}>
        One account works in every Afterclass game.
      </Empty>
    );
  }
  if (loading) return bones ? <Bones of={bones} part /> : <Bones />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  return <>{children}</>;
}

/** Sign in and come back to the page you were on. */
export function SignInLink({ className = 'ac-btn' }: { readonly className?: string }): ReactElement {
  return (
    <a
      className={className}
      href="/signin"
      onClick={(event) => {
        event.currentTarget.href = `/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      }}
    >
      Sign in
    </a>
  );
}
