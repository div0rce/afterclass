'use client';

// One guild: its colors, its roster and how it is doing this week. Everything a member, an officer
// or the owner can do to it starts here, and the server decides again on every one of those actions.
// There is no guild chat: a guild is a roster, an emblem and a score.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { platform } from '@quad/core';
import { getGame } from '@quad/config';
import { api, useApi } from '@/platform/api';
import { GuildFields, GuildProgress, VISIBILITY, draftOf, logLine, overlapHint, overlapLine, trophyLine } from '@/platform/guild-ui';
import { Sprite } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { GuildEmblem, Menu, MenuItem, Toast, guildBanner, inkOn, lit, seg, timeAgo, useAct, useConfirm, useReport, type Act } from '@/platform/social';
import { Empty, Gate, Notice, PlayerChip, Section } from '@/platform/ui';
import { Bones } from '@/platform/bones';
import { ClubCorner } from '@/platform/clubs';

const { guildCan } = platform;

const ROLE = { owner: 'Owner', officer: 'Officer', member: 'Member' } as const;

const OFFICERS_MAY: ReadonlyArray<readonly [keyof platform.GuildPermissions, string]> = [
  ['invite', 'Invite players'],
  ['approve', 'Approve requests to join'],
  ['kick', 'Remove members'],
  ['edit', 'Change the description and the emblem'],
];

function Edit({ guild, full, onClose, onSaved }: { readonly guild: platform.GuildDetail; readonly full: boolean; readonly onClose: () => void; readonly onSaved: () => void }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(draftOf(guild));
  const [permissions, setPermissions] = useState(guild.permissions);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  async function save(): Promise<void> {
    const before = draftOf(guild);
    const changed = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
    // Only what changed goes up: an officer who may edit the look must not send the owner's fields.
    const patch: platform.UpdateGuildCommand = {
      ...(full && draft.name.trim() !== before.name ? { name: draft.name.trim() } : {}),
      ...(full && draft.tag !== before.tag ? { tag: draft.tag } : {}),
      ...(draft.description.trim() !== before.description ? { description: draft.description.trim() } : {}),
      ...(full && draft.visibility !== before.visibility ? { visibility: draft.visibility } : {}),
      // A shop emblem the guild flies stays on while its colors change.
      ...(changed(draft.emblem, before.emblem) ? { emblem: draft.emblem } : {}),
      ...(full && changed(permissions, guild.permissions) ? { permissions } : {}),
    };
    if (Object.keys(patch).length === 0) return ref.current?.close();
    setState({ busy: true, error: '' });
    const res = await api('PATCH', `/api/v1/guilds/${seg(guild.slug)}`, patch);
    if (!res.ok) return setState({ busy: false, error: res.message });
    onSaved();
    ref.current?.close();
  }
  return (
    <dialog ref={ref} className="ac-dialog ac-dialog--sheet" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2>Edit crew</h2>
        <GuildFields draft={draft} onChange={setDraft} full={full} level={guild.progression.level} />
        {full ? (
          <fieldset className="ac-picker">
            <legend className="ac-legend">Officers may</legend>
            {OFFICERS_MAY.map(([key, label]) => (
              <label key={key} className="ac-check">
                <input type="checkbox" checked={permissions[key]} onChange={(event) => setPermissions({ ...permissions, [key]: event.target.checked })} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
        <div className="ac-actions">
          <button type="submit" className="ac-btn" disabled={state.busy}>
            {state.busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Friends of an officer who are not in the guild yet. The other players an officer can invite are those looking for a guild (`Recruits`). */
function InviteFriends({ guild, act, busy }: { readonly guild: platform.GuildDetail; readonly act: Act; readonly busy: string | null }): ReactElement {
  const friends = useApi<platform.FriendsResponse>('/api/v1/friends');
  const taken = new Set([...guild.roster.map((m) => m.card.handle), ...(guild.invites ?? []).map((i) => i.card.handle)]);
  const open = (friends.data?.friends ?? []).filter((f) => !taken.has(f.card.handle));
  return (
    <details className="ac-fold">
      <summary>Invite a friend{open.length > 0 ? ` (${open.length})` : ''}</summary>
      {friends.data === undefined ? (
        <Bones of={['rows 2 58']} part />
      ) : open.length === 0 ? (
        <p className="ac-hint">
          You can invite players on your friends list, and players looking for a crew. <Link href="/friends">Find more friends</Link>.
        </p>
      ) : (
        <ul className="ac-rows">
          {open.map((f) => (
            <li key={f.card.handle} className="ac-row ac-row--line">
              <PlayerChip card={f.card} />
              <span className="ac-row-end">
                <button
                  type="button"
                  className="ac-btn ac-btn--small"
                  disabled={busy !== null}
                  onClick={() => void act('invite:' + f.card.handle, 'POST', `/api/v1/guilds/${seg(guild.slug)}/invites`, { handle: f.card.handle }, `Invited @${f.card.handle}.`)}
                >
                  Invite
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

/** Players at this school who turned on "looking for a guild", best schedule match with the roster first. */
function Recruits({ guild, act, busy }: { readonly guild: platform.GuildDetail; readonly act: Act; readonly busy: string | null }): ReactElement {
  const loaded = useApi<platform.GuildRecruitsResponse>(`/api/v1/guilds/${seg(guild.slug)}/recruits`);
  const list = loaded.data?.recruits ?? [];
  return (
    <details className="ac-fold">
      <summary>Looking for a crew{list.length > 0 ? ` (${list.length})` : ''}</summary>
      {loaded.data === undefined ? (
        <Bones of={['rows 2 58']} part />
      ) : loaded.data === null ? (
        <Notice tone="bad">{loaded.error}</Notice>
      ) : list.length === 0 ? (
        <p className="ac-hint">Nobody at your school is looking for a crew right now. Players who turn it on show up here.</p>
      ) : (
        <ul className="ac-rows">
          {list.map((r) => (
            <li key={r.card.handle} className="ac-row ac-row--line">
              <PlayerChip card={r.card} sub={overlapLine(r)} />
              <span className="ac-row-end">
                <button
                  type="button"
                  className="ac-btn ac-btn--small"
                  disabled={busy !== null}
                  onClick={() => void act('invite:' + r.card.handle, 'POST', `/api/v1/guilds/${seg(guild.slug)}/invites`, { handle: r.card.handle }, `Invited @${r.card.handle}.`).then(() => loaded.reload())}
                >
                  Invite
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && loaded.data ? <p className="ac-hint">{overlapHint(loaded.data.lookbackDays)} They turned on “looking for a crew” and can turn it off any time.</p> : null}
    </details>
  );
}

export default function GuildPage(): ReactElement {
  const params = useParams<{ slug: string }>();
  const slug = (params.slug ?? '').toLowerCase();
  const router = useRouter();
  const { player, refresh } = usePlayer();
  const loaded = useApi<platform.GuildDetail>(player ? `/api/v1/guilds/${seg(slug)}` : null);
  const guild = loaded.data;
  const { busy, said, act } = useAct(async () => {
    loaded.reload();
    await refresh(); // joining or leaving changes the tag next to your name
  });
  const { ask, dialog: confirm } = useConfirm();
  const { report, dialog: reporting } = useReport();
  const [editing, setEditing] = useState(false);

  if (player && loaded.status === 404) {
    return (
      <div className="ac-room" style={{ '--room': '#0fa697', '--room-ink': '#0b0d1c' } as CSSProperties}>
        <title>Crew not found · Afterclass</title>
        <Empty
          icon="banner"
          title="No crew at this address"
          action={
            <Link className="ac-btn" href="/guilds">
              See every crew
            </Link>
          }
        >
          It may have been disbanded.
        </Empty>
      </div>
    );
  }

  const accent = guild ? lit(guild.emblem.bg, lit(guild.emblem.fg)) : '#0fa697';
  // The lowest score that still counts: the guild's week is its top scorers only.
  const cutoff = guild ? ([...guild.roster].sort((a, b) => b.weekScore - a.weekScore)[guild.scoring.top - 1]?.weekScore ?? 0) : 0;
  const role = guild?.viewer.role;
  // Someone who sees a menu on other rows gets an empty slot on the rows without one.
  const managing = guild ? role === 'owner' || guildCan(role, guild.permissions, 'kick') : false;
  const base = `/api/v1/guilds/${seg(slug)}`;
  const me = player?.card.handle;

  function leave(): void {
    ask({
      title: 'Leave this crew?',
      body: 'Your points this week stop counting for it. You can join another crew straight away.',
      action: 'Leave crew',
      tone: 'bad',
      run: async () => {
        const res = await act('leave', 'POST', '/api/v1/guilds/leave');
        if (res.ok) router.push('/guilds');
      },
    });
  }
  function disband(name: string, alone: boolean): void {
    ask({
      title: `Disband ${name}?`,
      body: alone
        ? 'The crew closes and its tag is freed. This cannot be undone.'
        : 'Every member is removed and the tag is freed. This cannot be undone. To leave without closing it, hand the crew to a member first.',
      action: 'Disband crew',
      tone: 'bad',
      run: async () => {
        const res = await act('disband', 'DELETE', base);
        if (res.ok) router.push('/guilds');
      },
    });
  }

  return (
    <div className="ac-room" style={{ '--room': accent, '--room-ink': inkOn(accent) } as CSSProperties}>
      <title>{`${guild?.name ?? 'Guild'} · Afterclass`}</title>
      <Gate loading={player === undefined || (player !== null && guild === undefined)} signedOut={player === null} error={loaded.error}>
        {player && guild ? (
          <>
            <header className="ac-crest">
              <div className="ac-crest-banner" style={guildBanner(guild.emblem)} />
              <div className="ac-crest-body">
                <GuildEmblem emblem={guild.emblem} size={96} />
                <div className="ac-crest-id">
                  <h1>
                    {guild.name}
                    {guild.tag ? <span className="ac-tag">{guild.tag}</span> : null}
                    {guild.club && guild.club.kind !== 'crew' ? <span className="ac-tag">{guild.club.kind === 'house' ? 'House' : 'Club'}</span> : null}
                  </h1>
                  <p className="ac-crest-sub">
                    <span>
                      {guild.members}/{guild.capacity} members
                    </span>
                    <span>{VISIBILITY.find((v) => v.value === guild.visibility)?.short}</span>
                  </p>
                </div>
                <div className="ac-crest-actions">
                  {role ? (
                    <>
                      <span className="ac-mark">
                        <Sprite name={role === 'owner' ? 'crown' : role === 'officer' ? 'shield' : 'check'} size={14} /> {ROLE[role]}
                      </span>
                      <Menu label={guild.name}>
                        {guildCan(role, guild.permissions, 'edit') ? <MenuItem onClick={() => setEditing(true)}>Edit crew</MenuItem> : null}
                        {role === 'owner' ? (
                          <MenuItem tone="bad" onClick={() => disband(guild.name, guild.members <= 1)}>
                            Disband crew
                          </MenuItem>
                        ) : (
                          <MenuItem tone="bad" onClick={leave}>
                            Leave crew
                          </MenuItem>
                        )}
                      </Menu>
                    </>
                  ) : (
                    <>
                      {guild.status !== 'active' ? null : guild.viewer.inAnotherGuild ? (
                        <span className="ac-mark">You are in another crew</span>
                      ) : guild.viewer.pending === 'invite' ? (
                        <>
                          <button type="button" className="ac-btn" disabled={busy !== null} onClick={() => void act('join', 'POST', `${base}/join`, undefined, `Welcome to ${guild.name}.`)}>
                            Accept invitation
                          </button>
                          <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('decline', 'DELETE', `${base}/invites`, undefined, 'Invitation declined.')}>
                            Decline
                          </button>
                        </>
                      ) : guild.viewer.pending === 'request' ? (
                        <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('unask', 'DELETE', `${base}/requests`, undefined, 'Request cancelled.')}>
                          Cancel request
                        </button>
                      ) : guild.members >= guild.capacity ? (
                        <span className="ac-mark">Full</span>
                      ) : guild.visibility === 'public' ? (
                        <button type="button" className="ac-btn" disabled={busy !== null} onClick={() => void act('join', 'POST', `${base}/join`, undefined, `Welcome to ${guild.name}.`)}>
                          Join
                        </button>
                      ) : guild.visibility === 'request' ? (
                        <button type="button" className="ac-btn" disabled={busy !== null} onClick={() => void act('ask', 'POST', `${base}/requests`, undefined, 'Asked. An officer will answer.')}>
                          Ask to join
                        </button>
                      ) : (
                        <span className="ac-mark">
                          <Sprite name="lock" size={14} /> Invite only
                        </span>
                      )}
                      <Menu label={guild.name}>
                        <MenuItem onClick={() => report('guild', guild.slug, guild.name)}>Report crew</MenuItem>
                      </Menu>
                    </>
                  )}
                </div>
              </div>
              <div className="ac-crest-more">
                {guild.description ? <p className="ac-crest-bio">{guild.description}</p> : null}
                <ul className="ac-facts">
                  <li>Started {new Date(guild.foundedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</li>
                  {guild.viewer.inAnotherGuild && guild.viewer.pending === 'invite' ? <li>You are invited. Leave your crew to accept.</li> : null}
                </ul>
              </div>
            </header>

            {guild.status === 'suspended' ? <Notice tone="bad">A moderator suspended this crew. Only its members can see it, and it scores nothing until it is restored.</Notice> : null}

            <section className="ac-section">
              <dl className="ac-stats ac-stats--wide">
                <div>
                  <dt>This week</dt>
                  <dd>{guild.weekScore.toLocaleString('en-US')}</dd>
                </div>
                <div>
                  <dt>Rank this week</dt>
                  <dd>{guild.stats.rank ? `#${guild.stats.rank}` : '–'}</dd>
                </div>
                <div>
                  <dt>Scored this week</dt>
                  <dd>
                    {guild.stats.activeThisWeek}
                    <small> of {guild.members}</small>
                  </dd>
                </div>
                <div>
                  <dt>All time</dt>
                  <dd>{guild.stats.allTimeScore.toLocaleString('en-US')}</dd>
                </div>
              </dl>
              <p className="ac-hint">
                A crew’s week is its top {guild.scoring.top} scorers in {getGame(guild.scoring.gameId)?.name ?? 'the current game'}, up to {guild.scoring.memberCap} points each. A bigger crew
                does not win by being bigger.
              </p>
            </section>

            {guild.club ? <ClubCorner slug={guild.slug} club={guild.club} act={act} busy={busy} ask={ask} report={report} reload={loaded.reload} /> : null}

            <Section title="Progress">
              <GuildProgress progression={guild.progression} />
            </Section>

            {guild.requests && guild.requests.length > 0 ? (
              <Section title={`Asking to join (${guild.requests.length})`}>
                <ul className="ac-rows">
                  {guild.requests.map((r) => (
                    <li key={r.card.handle} className="ac-row ac-row--you">
                      <PlayerChip card={r.card} sub={`Asked ${timeAgo(r.at)}`} />
                      <span className="ac-row-end">
                        <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => void act('let:' + r.card.handle, 'POST', `${base}/requests/${seg(r.card.handle)}/accept`, undefined, `@${r.card.handle} is in.`)}>
                          Accept
                        </button>
                        <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => void act('refuse:' + r.card.handle, 'DELETE', `${base}/requests/${seg(r.card.handle)}`)}>
                          Decline
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <Section title={`Roster (${guild.roster.length})`}>
              <ul className="ac-rows">
                {guild.roster.map((m) => {
                  const handle = m.card.handle;
                  const self = handle === me;
                  // What this player adds to the guild's week: capped, and only for its top scorers.
                  const counts = m.weekScore > 0 && m.weekScore >= cutoff;
                  const capped = m.weekScore >= guild.scoring.memberCap;
                  const canRemove = !self && m.role !== 'owner' && guildCan(role, guild.permissions, 'kick') && (role === 'owner' || m.role === 'member');
                  const manage = role === 'owner' && !self;
                  return (
                    <li key={handle} className={self ? 'ac-row ac-row--line ac-row--you' : 'ac-row ac-row--line'}>
                      <PlayerChip card={m.card} sub={m.role === 'member' ? `Joined ${timeAgo(m.joinedAt)}` : ROLE[m.role]} />
                      <span className="ac-row-end">
                        {capped && counts ? <span className="ac-tag">max</span> : null}
                        <span className={counts ? 'ac-score' : 'ac-score ac-dim'} title={counts || m.weekScore === 0 ? 'Points for the crew this week' : `Outside the crew’s top ${guild.scoring.top} this week`}>
                          {Math.min(m.weekScore, guild.scoring.memberCap).toLocaleString('en-US')}
                        </span>
                        {manage || canRemove ? (
                          <Menu label={`@${handle}`}>
                            {manage ? (
                              <>
                                <MenuItem
                                  onClick={() =>
                                    void act('role:' + handle, 'PUT', `${base}/members/${seg(handle)}/role`, { role: m.role === 'officer' ? 'member' : 'officer' }, m.role === 'officer' ? `@${handle} is a member again.` : `@${handle} is an officer.`)
                                  }
                                >
                                  {m.role === 'officer' ? 'Make a member again' : 'Make an officer'}
                                </MenuItem>
                                <MenuItem
                                  onClick={() =>
                                    ask({
                                      title: `Hand the crew to @${handle}?`,
                                      body: 'They become the owner. You stay on as an officer, and only they can hand it back.',
                                      action: 'Hand over the crew',
                                      run: () => act('transfer', 'POST', `${base}/transfer`, { handle }, `@${handle} owns the crew now.`),
                                    })
                                  }
                                >
                                  Hand over the crew
                                </MenuItem>
                              </>
                            ) : null}
                            {canRemove ? (
                              <MenuItem
                                tone="bad"
                                onClick={() =>
                                  ask({
                                    title: `Remove @${handle}?`,
                                    body: 'They leave the roster and are told. They can ask to join again.',
                                    action: 'Remove from crew',
                                    tone: 'bad',
                                    run: () => act('kick:' + handle, 'DELETE', `${base}/members/${seg(handle)}`, undefined, `@${handle} removed.`),
                                  })
                                }
                              >
                                Remove from crew
                              </MenuItem>
                            ) : null}
                          </Menu>
                        ) : managing ? (
                          <span className="ac-more-gap" />
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="ac-hint">Each number is what that player adds to the crew this week.</p>
              {guild.invites ? <InviteFriends guild={guild} act={act} busy={busy} /> : null}
              {guild.invites && guild.members < guild.capacity ? <Recruits guild={guild} act={act} busy={busy} /> : null}
              {guild.invites && guild.invites.length > 0 ? (
                <details className="ac-fold">
                  <summary>Invited, not answered ({guild.invites.length})</summary>
                  <ul className="ac-rows">
                    {guild.invites.map((i) => (
                      <li key={i.card.handle} className="ac-row ac-row--line">
                        <PlayerChip card={i.card} sub={`Invited ${timeAgo(i.at)}`} />
                        <span className="ac-row-end">
                          <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => void act('uninvite:' + i.card.handle, 'DELETE', `${base}/invites/${seg(i.card.handle)}`, undefined, 'Invitation taken back.')}>
                            Take back
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </Section>

            <Section title="Badges">
              <ul className="ac-badges">
                {guild.badges.map((b) => (
                  <li key={b.id} className="ac-badge" data-earned={b.earned}>
                    <Sprite name={b.earned ? 'star' : 'lock'} size={20} />
                    <span>
                      <strong>{b.name}</strong>
                      <small>{b.description}</small>
                    </span>
                    <span className="ac-sr">{b.earned ? 'Earned' : 'Not earned yet'}</span>
                  </li>
                ))}
              </ul>
            </Section>

            {guild.trophies.length > 0 ? (
              <Section title="Trophies">
                <ul className="ac-rows">
                  {guild.trophies.map((t) => {
                    const { title, href } = trophyLine(t);
                    const text = (
                      <span className="ac-player-text">
                        <span className="ac-player-name">{title}</span>
                        <span className="ac-player-sub">
                          {t.kind === 'event' ? new Date(t.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Crew board'}
                        </span>
                      </span>
                    );
                    return (
                      <li key={`${t.kind}:${t.at}:${title}`} className="ac-row">
                        <span className="ac-rank">#{t.rank}</span>
                        {href ? (
                          <Link className="ac-player" href={href}>
                            {text}
                          </Link>
                        ) : (
                          <span className="ac-player">{text}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Section>
            ) : null}

            {guild.log && guild.log.length > 0 ? (
              <details className="ac-fold">
                <summary>Crew log</summary>
                <ul className="ac-log">
                  {guild.log.map((entry, index) => (
                    <li key={`${entry.at}:${index}`}>
                      <span>{logLine(entry)}</span>
                      <time dateTime={entry.at}>{timeAgo(entry.at)}</time>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        ) : null}
      </Gate>
      {editing && guild && role ? <Edit guild={guild} full={role === 'owner'} onClose={() => setEditing(false)} onSaved={loaded.reload} /> : null}
      <Toast said={said} />
      {confirm}
      {reporting}
    </div>
  );
}
