'use client';

// apps/web — Scores: every board the API lists, one at a time. The board, scope and period live in the URL, so
// a view can be shared and the back button works. Ranks, ties and who may appear are the server's.
import { Suspense, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { listTenants } from '@quad/config';
import { platform } from '@quad/core';
import './scores.css';
import { api, useApi } from './api';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import { Bones } from './bones';
import { Empty, Gate, Notice, Pills, PlayerChip, Room, Section, SignInLink } from './ui';

const SCOPES: Readonly<Record<platform.ScoreScope, string>> = { university: 'Everyone', friends: 'Friends', guild: 'My crew' };
const PERIODS: Readonly<Record<platform.ScorePeriod, string>> = { week: 'This week', season: 'This season', all: 'All time' };
const NOBODY: Readonly<Record<platform.ScorePeriod, string>> = {
  week: 'Nobody has scored this week yet',
  season: 'Nobody has scored this season yet',
  all: 'Nobody has scored yet',
};
// How to get on each board, said wherever a board has no row to show. Unlisted boards say "Play".
const HOW: Readonly<Record<string, string>> = {
  'quad.placed': 'Place a pixel',
  'quad.standing': 'Place a pixel and keep it standing',
  'bus.best': 'Catch the last bus',
  'exam.best': 'Cheat your way to a 4.00',
  'sandwich.best': 'Out-stack a cook',
  points: 'Unlock an achievement',
  invites: 'Invite a friend',
  guilds: 'Play with your crew',
};

/** The key under an empty board: straight to the thing that puts a player on it. `quadUrl` is null while Quad is closed. */
export function firstKey(boardId: string, quadUrl: string | null): { readonly label: string; readonly href: string } {
  if (boardId === 'points') return { label: 'See what unlocks', href: '/achievements' };
  if (boardId === 'invites') return { label: 'Invite a friend', href: '/invite' };
  if (boardId === 'guilds') return { label: 'Find a crew', href: '/guilds' };
  if (boardId === 'bus.best') return { label: 'Play Last Bus', href: '/bus' };
  if (boardId === 'exam.best') return { label: 'Play Eyes Down', href: '/exam' };
  if (boardId === 'sandwich.best') return { label: 'Play Fat Sandwich', href: '/sandwich' };
  if (boardId.startsWith('quad.') && quadUrl) return { label: 'Place the first pixel', href: new URL('/canvas', quadUrl).toString() };
  return { label: 'Open the arcade', href: '/arcade' };
}

const count = (n: number): string => n.toLocaleString('en-US');

function Emblem({ guild, size }: { readonly guild: platform.GuildSummary; readonly size: number }): ReactElement {
  const { emblem } = guild;
  return (
    <span className="sc-emblem" style={{ '--size': `${size}px`, background: emblem.bg, color: emblem.fg } as CSSProperties} aria-hidden="true">
      {emblem.art ? <ItemArt art={emblem.art} /> : <Sprite name={emblem.shape} size="62%" />}
    </span>
  );
}

function Who({ row }: { readonly row: platform.ScoreRow }): ReactElement | null {
  if (row.card) return <PlayerChip card={row.card} />;
  if (!row.guild) return null;
  return (
    <Link className="ac-player" href={`/guilds/${encodeURIComponent(row.guild.slug)}`}>
      <Emblem guild={row.guild} size={40} />
      <span className="ac-player-text">
        <span className="ac-player-name">
          {row.guild.name}
          {row.guild.tag ? <span className="ac-tag">{row.guild.tag}</span> : null}
        </span>
        <span className="ac-player-sub">{`${count(row.guild.members)} of ${count(row.guild.capacity)} members`}</span>
      </span>
    </Link>
  );
}

function Score({ row, unit }: { readonly row: platform.ScoreRow; readonly unit: string }): ReactElement {
  return (
    <span className="ac-score">
      {platform.scoreText(unit, row.score)}
      <span className="ac-sr">{` ${unit}`}</span>
    </span>
  );
}

function Ranked({ row, unit }: { readonly row: platform.ScoreRow; readonly unit: string }): ReactElement {
  return (
    <>
      <span className="ac-rank">
        <span className="ac-sr">Rank </span>
        {row.rank}
      </span>
      <Who row={row} />
      <span className="ac-row-end">
        <Score row={row} unit={unit} />
      </span>
    </>
  );
}

function Podium({ rows, unit, isYou }: { readonly rows: readonly platform.ScoreRow[]; readonly unit: string; readonly isYou: (row: platform.ScoreRow) => boolean }): ReactElement {
  return (
    <ol className="sc-podium" aria-label="Top three">
      {rows.map((row, i) => {
        const name = row.card ? (row.card.displayName ?? `@${row.card.handle}`) : (row.guild?.name ?? '');
        const href = row.card ? `/u/${encodeURIComponent(row.card.handle)}` : `/guilds/${encodeURIComponent(row.guild?.slug ?? '')}`;
        return (
          <li key={href} className="sc-step" data-place={i + 1}>
            <span className="sc-step-rank">
              <span className="ac-sr">Rank </span>
              {row.rank}
            </span>
            {row.card ? <Avatar card={row.card} size={56} /> : row.guild ? <Emblem guild={row.guild} size={56} /> : null}
            <Link className="sc-step-name" href={href} title={name}>
              {name}
            </Link>
            {isYou(row) ? <span className="ac-tag">You</span> : null}
            <span className="sc-step-score">
              <Score row={row} unit={unit} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Board({ quadUrl }: { readonly quadUrl: string | null }): ReactElement {
  const { player } = usePlayer();
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const boards = useApi<platform.ScoreBoardsResponse>('/api/v1/scores/boards');
  const [extra, setExtra] = useState<{ path: string; rows: readonly platform.ScoreRow[]; next: string | null; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const controls = useRef<HTMLDivElement>(null);

  const list = boards.data?.boards ?? [];
  const board = list.find((b) => b.id === params.get('board')) ?? list[0];
  const scope = board?.scopes.find((s) => s === params.get('scope')) ?? board?.scopes[0] ?? 'university';
  const period = board?.periods.find((p) => p === params.get('period')) ?? board?.periods[0] ?? 'all';

  // A visitor has no university of their own. With one campus there is nothing to ask.
  const campuses = listTenants().filter((t) => t.status === 'active');
  const campus = campuses.find((t) => t.slug === params.get('university')) ?? (campuses.length === 1 ? campuses[0] : undefined);

  const needsAccount = player === null && board !== undefined && !(board.public && scope === 'university');
  const ready = board !== undefined && player !== undefined && !needsAccount && (player !== null || campus !== undefined);
  const path = ready
    ? `/api/v1/scores?board=${encodeURIComponent(board.id)}&scope=${scope}&period=${period}${player ? '' : `&university=${encodeURIComponent(campus?.slug ?? '')}`}`
    : null;
  const first = useApi<platform.ScoresResponse>(path);
  const more = extra && extra.path === path ? extra : null;
  const rows = [...(first.data?.rows ?? []), ...(more?.rows ?? [])];
  const next = more ? more.next : (first.data?.nextCursor ?? null);

  // On a phone the board pills scroll sideways; a board opened from a link must not start off-screen.
  const boardId = board?.id;
  useEffect(() => {
    controls.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [boardId]);

  function choose(key: string, value: string): void {
    const query = new URLSearchParams(params.toString());
    query.set(key, value);
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  }

  async function loadMore(): Promise<void> {
    if (!path || !next) return;
    setBusy(true);
    const res = await api<platform.ScoresResponse>('GET', `${path}&cursor=${encodeURIComponent(next)}`);
    setBusy(false);
    setExtra({
      path,
      rows: [...(more?.rows ?? []), ...(res.data?.rows ?? [])],
      next: res.ok && res.data ? res.data.nextCursor : next,
      error: res.ok ? '' : res.message,
    });
  }

  if (!board) {
    return (
      <Gate loading={boards.data === undefined} error={boards.error}>
        <Empty icon="trophy" title="No boards yet">
          Boards open with the first game.
        </Empty>
      </Gate>
    );
  }

  const you = first.data?.you ?? null;
  const isYou = (row: platform.ScoreRow): boolean =>
    you !== null && (row.card ? row.card.handle === you.card?.handle : row.guild !== undefined && row.guild.slug === you.guild?.slug);
  const unit = board.unit;
  const how = HOW[board.id] ?? 'Play';
  const start = firstKey(board.id, quadUrl);
  const noGuild = scope === 'guild' && first.status === 404;

  return (
    <>
      <div className="sc-controls" ref={controls}>
        <Pills label="Board" options={list.map((b) => ({ value: b.id, label: b.name }))} value={board.id} onChange={(v) => choose('board', v)} />
        {board.scopes.length > 1 ? (
          <Pills label="Who" options={board.scopes.map((s) => ({ value: s, label: SCOPES[s] }))} value={scope} onChange={(v) => choose('scope', v)} />
        ) : null}
        {board.periods.length > 1 ? (
          <Pills label="When" options={board.periods.map((p) => ({ value: p, label: PERIODS[p] }))} value={period} onChange={(v) => choose('period', v)} />
        ) : null}
        {player === null && campuses.length > 1 ? (
          <Pills label="University" options={campuses.map((t) => ({ value: t.slug, label: t.publicTitle }))} value={campus?.slug ?? ''} onChange={(v) => choose('university', v)} />
        ) : null}
      </div>

      <Section title={board.game ? `${board.game.name}: ${board.name.toLowerCase()}` : board.name}>
        {needsAccount ? (
          <Empty icon="person" title="Sign in to see this board" action={<SignInLink />}>
            Friends, crew and account boards need to know who you are.
          </Empty>
        ) : player === null && !campus ? (
          <Empty icon="trophy" title="Pick a university">
            Every board belongs to one campus.
          </Empty>
        ) : noGuild ? (
          <Empty icon="banner" title="You are not in a crew yet" action={<Link className="ac-btn" href="/guilds">Find a crew</Link>}>
            Join one to see how you rank inside it.
          </Empty>
        ) : (
          <Gate loading={first.data === undefined} error={first.error} bones={['rows 6 58']}>
            <p className="ac-dim ac-small" role="status">
              {`${PERIODS[period]} · ${count(first.data?.total ?? 0)} ranked · counted in ${unit}`}
            </p>
            {rows.length === 0 ? (
              scope === 'friends' ? null : (
                <Empty icon="trophy" title={NOBODY[period]} action={<Link className="ac-btn" href={start.href}>{start.label}</Link>} />
              )
            ) : (
              <>
                <Podium rows={rows.slice(0, 3)} unit={unit} isYou={isYou} />
                {rows.length > 3 ? (
                  <ol className="ac-rows">
                    {rows.slice(3).map((row) => (
                      <li key={row.card?.handle ?? row.guild?.slug} className={isYou(row) ? 'ac-row sc-row ac-row--you' : 'ac-row sc-row'}>
                        <Ranked row={row} unit={unit} />
                      </li>
                    ))}
                  </ol>
                ) : null}
              </>
            )}
            {scope === 'friends' && (first.data?.total ?? 0) <= 1 ? (
              <Empty icon="heart" title="Add friends to see how you compare" action={<Link className="ac-btn" href="/friends">Find friends</Link>}>
                This board is you and the people you have added.
              </Empty>
            ) : null}
            {more?.error ? <Notice tone="bad">{more.error}</Notice> : null}
            {next ? (
              <button type="button" className="ac-btn ac-btn--quiet sc-more" disabled={busy} onClick={() => void loadMore()}>
                {busy ? 'Loading…' : 'Load more'}
              </button>
            ) : null}
            {you && !rows.some(isYou) ? (
              <div className="ac-row sc-row ac-row--you sc-you" role="group" aria-label={board.kind === 'guilds' ? 'Your crew' : 'Your rank'}>
                <Ranked row={you} unit={unit} />
              </div>
            ) : null}
            {player && !you && rows.length > 0 && board.kind === 'players' ? (
              <p className="ac-dim ac-small">{`You are not on this board yet. ${how} to get on it.`}</p>
            ) : null}
          </Gate>
        )}
      </Section>
    </>
  );
}

export function ScoresRoom({ quadUrl }: { /** Where Quad is played, when it is open. */ readonly quadUrl: string | null }): ReactElement {
  return (
    <Room room="scores" lede="Real numbers from real play. One board per game, never mixed.">
      {/* useSearchParams needs a boundary so the rest of the room can be sent ahead of it. */}
      <Suspense fallback={<Bones />}>
        <Board quadUrl={quadUrl} />
      </Suspense>
    </Room>
  );
}
