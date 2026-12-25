'use client';

// Guilds: one guild per player, shared by every game. This room is where you find one, answer an
// invitation, or found your own.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import type { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { GuildFields, GuildRow, draftOf, overlapHint, overlapLine } from '@/platform/guild-ui';
import { usePlayer, type Player } from '@/platform/player';
import { GuildEmblem, Toast, guildBanner, inkOn, seg, timeAgo, useAct } from '@/platform/social';
import { Empty, Gate, Notice, Room, Section, Tickets } from '@/platform/ui';
import Link from 'next/link';

const ROLE = { owner: 'You own it', officer: 'You are an officer', member: 'You are a member' } as const;

/**
 * "Looking for a guild": off until the player turns it on (docs/PAIRING.md). On, guilds at their
 * university with an open seat can see them and invite them, and they see those guilds here, the
 * ones whose members play on the same days first. Off takes them off every list at once.
 */
function Looking(): ReactElement {
  const loaded = useApi<platform.GuildSeekingResponse>('/api/v1/pairing/guild');
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const data = loaded.data;
  async function flip(on: boolean): Promise<void> {
    setState({ busy: true, error: '' });
    const res = await api<platform.GuildSeekingResponse>('PUT', '/api/v1/pairing/guild', { on });
    setState({ busy: false, error: res.ok ? '' : res.message });
    if (res.ok) loaded.reload();
  }
  return (
    <Section title="Looking for a crew">
      <label className="ac-check">
        <input type="checkbox" role="switch" checked={data?.on ?? false} disabled={!data || state.busy} onChange={(event) => void flip(event.target.checked)} aria-describedby="looking-about" />
        <span>
          Let crews find me
          <small id="looking-about">Crews at your school with an open seat see your card and can invite you. We match on the days you played and the games you play, nothing else. Turn it off any time.</small>
        </span>
      </label>
      {state.error || loaded.error ? <Notice tone="bad">{state.error || loaded.error}</Notice> : null}
      {data?.on && data.guilds ? (
        data.guilds.length > 0 ? (
          <>
            <div className="ac-rows">
              {data.guilds.map(({ guild, sharedDays, sharedGames }) => (
                <GuildRow key={guild.slug} guild={guild} note={overlapLine({ sharedDays, sharedGames })} />
              ))}
            </div>
            <p className="ac-hint">{overlapHint(data.lookbackDays)}</p>
          </>
        ) : (
          <p className="ac-hint">No crew here has an open seat right now. You stay on the list, and crews that open up can still find you.</p>
        )
      ) : null}
    </Section>
  );
}

function Found({ player, cost, onClose }: { readonly player: Player; readonly cost: number; readonly onClose: () => void }): ReactElement {
  const router = useRouter();
  const { refresh } = usePlayer();
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(draftOf());
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const short = Math.max(0, cost - player.tickets);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  async function found(): Promise<void> {
    setState({ busy: true, error: '' });
    const command: platform.CreateGuildCommand = {
      name: draft.name.trim(),
      tag: draft.tag,
      visibility: draft.visibility,
      emblem: draft.emblem,
      ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    };
    const res = await api<{ slug: string }>('POST', '/api/v1/guilds', command);
    if (!res.ok || !res.data) return setState({ busy: false, error: res.message });
    await refresh(); // the tickets it cost, and the tag you now wear
    router.push(`/guilds/${seg(res.data.slug)}`);
  }
  return (
    <dialog ref={ref} className="ac-dialog ac-dialog--sheet" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void found();
        }}
      >
        <h2>Start a crew</h2>
        <GuildFields draft={draft} onChange={setDraft} full />
        {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
        <p className="ac-cost">
          {cost > 0 ? (
            <>
              Costs <Tickets amount={cost} />
              {short > 0 ? (
                <span className="ac-dim">
                  {' '}
                  You have {player.tickets.toLocaleString('en-US')}: {short.toLocaleString('en-US')} short. Play to earn more.
                </span>
              ) : null}
            </>
          ) : (
            'Free to start.'
          )}
        </p>
        <div className="ac-actions">
          <button type="submit" className="ac-btn" disabled={state.busy || short > 0}>
            {state.busy ? 'Starting…' : 'Start the crew'}
          </button>
          <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function GuildsPage(): ReactElement {
  const router = useRouter();
  const { player, refresh } = usePlayer();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [founding, setFounding] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const loaded = useApi<platform.GuildsResponse>(player ? '/api/v1/guilds' : null);
  // A search is its own request: the room stays put under the keyboard while it is in flight.
  const search = useApi<platform.GuildsResponse>(player && q ? `/api/v1/guilds?q=${encodeURIComponent(q)}` : null);
  const { busy, said, act } = useAct(loaded.reload);
  const data = loaded.data;
  const mine = data?.mine;
  const listed = q ? search.data?.guilds : data?.guilds;

  async function accept(guild: platform.GuildSummary): Promise<void> {
    const res = await act('join:' + guild.slug, 'POST', `/api/v1/guilds/${seg(guild.slug)}/join`);
    if (!res.ok) return;
    await refresh();
    router.push(`/guilds/${seg(guild.slug)}`);
  }

  return (
    <Room
      room="guilds"
      lede="Pick your people. One crew, in every game."
      aside={
        // Its place is kept while it loads, so the title never moves.
        player && data !== null && !mine ? (
          <button type="button" className="ac-btn" style={{ visibility: data ? undefined : 'hidden' }} onClick={() => setFounding(true)}>
            Start a crew
          </button>
        ) : null
      }
    >
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={loaded.error}>
        {player && data ? (
          <>
            {mine ? (
              <Section title="Your crew">
                <Link className="ac-mine" href={`/guilds/${seg(mine.slug)}`} style={{ '--banner': guildBanner(mine.emblem).background, background: mine.emblem.bg, color: inkOn(mine.emblem.bg) } as CSSProperties}>
                  <GuildEmblem emblem={mine.emblem} size={72} />
                  <span className="ac-mine-text">
                    <strong>
                      {mine.name}
                      {mine.tag ? <span className="ac-tag">{mine.tag}</span> : null}
                    </strong>
                    <span>
                      {ROLE[mine.role]} · {mine.members}/{mine.capacity} members
                    </span>
                  </span>
                  <span className="ac-mine-score">
                    <strong>{mine.weekScore.toLocaleString('en-US')}</strong>
                    <span>this week</span>
                  </span>
                </Link>
              </Section>
            ) : null}

            {data.invites.length > 0 ? (
              <Section title={`Invitations (${data.invites.length})`}>
                <ul className="ac-rows">
                  {data.invites.map(({ guild, from, at }) => (
                    <li key={guild.slug} className="ac-row ac-row--you">
                      <Link className="ac-player" href={`/guilds/${seg(guild.slug)}`}>
                        <GuildEmblem emblem={guild.emblem} size={44} />
                        <span className="ac-player-text">
                          <span className="ac-player-name">
                            <span>{guild.name}</span>
                            {guild.tag ? <span className="ac-tag">{guild.tag}</span> : null}
                          </span>
                          <span className="ac-player-sub">
                            {from ? `@${from.handle} invited you` : 'Invited'} {timeAgo(at)}
                          </span>
                        </span>
                      </Link>
                      <span className="ac-row-end">
                        {mine ? (
                          <span className="ac-dim ac-small">Leave your crew to join</span>
                        ) : (
                          <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => void accept(guild)}>
                            Join
                          </button>
                        )}
                        <button
                          type="button"
                          className="ac-btn ac-btn--small ac-btn--quiet"
                          disabled={busy !== null}
                          onClick={() => void act('decline:' + guild.slug, 'DELETE', `/api/v1/guilds/${seg(guild.slug)}/invites`, undefined, 'Invitation declined.')}
                        >
                          Decline
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {mine ? null : <Looking />}

            <Section title={mine ? 'Every crew' : 'Find a crew'}>
              <label className="ac-find">
                <span className="ac-sr">Search crews by name or tag</span>
                <input className="ac-input" type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search crews by name or tag" maxLength={32} enterKeyHint="search" />
              </label>
              {listed === undefined ? (
                <p className="ac-hint" role="status">
                  Searching…
                </p>
              ) : listed === null ? (
                <Notice tone="bad">{search.error}</Notice>
              ) : listed.length > 0 ? (
                <div className="ac-rows">
                  {listed.map((guild) => (
                    <GuildRow key={guild.slug} guild={guild} />
                  ))}
                </div>
              ) : q ? (
                <p className="ac-hint" role="status">
                  No crew matches “{q}”.
                </p>
              ) : (
                <Empty
                  icon="banner"
                  title="No crews yet"
                  {...(mine
                    ? {}
                    : {
                        action: (
                          <button type="button" className="ac-btn" onClick={() => setFounding(true)}>
                            Start the first one
                          </button>
                        ),
                      })}
                >
                  Somebody has to go first.
                </Empty>
              )}
              <p className="ac-hint">A crew’s week is its best scorers’ points, each one capped, so the biggest crew does not win by size.</p>
            </Section>
          </>
        ) : null}
      </Gate>
      {founding && player && data ? <Found player={player} cost={data.createCost} onClose={() => setFounding(false)} /> : null}
      <Toast said={said} />
    </Room>
  );
}
