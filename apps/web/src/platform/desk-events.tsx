'use client';

// apps/web — events as staff run them: set one up, publish it, look after its entrants, record the
// bracket and make the results final. Entry is always free and prizes are tickets and items: this
// screen has no field for money, and the server refuses a request that carries one.
import './events.css';
import './admin.css';
import { useState, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { platform } from '@quad/core';
import { api, useApi } from './api';
import { DeskRoom, isAdmin, useAsk } from './desk';
import { Bracket, EventCard, STATE_LABEL, nameOf } from './events';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { Toast, ordinal, seg, useAct, type Act } from './social';
import { Empty, Gate, Notice, PlayerChip, Section } from './ui';

type Detail = platform.EventDetail;

interface PrizeField {
  readonly rank: string;
  readonly tickets: string;
  readonly itemId: string;
}

interface Fields {
  readonly title: string;
  readonly description: string;
  readonly format: platform.EventFormat;
  readonly entryKind: platform.EventEntryKind;
  readonly gameId: string;
  readonly opens: string;
  readonly closes: string;
  readonly starts: string;
  readonly ends: string;
  readonly capacity: string;
  readonly minAge: string;
  readonly mustHavePlayed: boolean;
  readonly major: boolean;
  readonly inviteOnly: boolean;
  readonly prizes: readonly PrizeField[];
}

const two = (n: number): string => String(n).padStart(2, '0');
/** A moment as a datetime-local field shows it: this device's own time. */
function toField(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
const toIso = (field: string): string => (field && !Number.isNaN(Date.parse(field)) ? new Date(field).toISOString() : '');

function fieldsOf(event: Detail | null, firstGame: string): Fields {
  if (!event) {
    return { title: '', description: '', format: 'leaderboard', entryKind: 'solo', gameId: firstGame, opens: '', closes: '', starts: '', ends: '', capacity: '', minAge: '', mustHavePlayed: false, major: false, inviteOnly: false, prizes: [{ rank: '1', tickets: '500', itemId: '' }] };
  }
  return {
    title: event.title,
    description: event.description,
    format: event.format,
    entryKind: event.entryKind,
    gameId: event.game?.id ?? '',
    opens: toField(event.registrationOpensAt),
    closes: toField(event.registrationClosesAt),
    starts: toField(event.startsAt),
    ends: toField(event.endsAt),
    capacity: event.capacity?.toString() ?? '',
    minAge: event.eligibility.minAccountAgeDays?.toString() ?? '',
    mustHavePlayed: event.eligibility.mustHavePlayed ?? false,
    major: event.major,
    inviteOnly: event.inviteOnly,
    prizes: event.prizes.map((p) => ({ rank: String(p.rank), tickets: String(p.tickets), itemId: p.item?.id ?? '' })),
  };
}

function commandOf(f: Fields): platform.StaffEventCommand {
  return {
    title: f.title.trim(),
    description: f.description.trim(),
    format: f.format,
    entryKind: f.entryKind,
    gameId: f.gameId || null,
    registrationOpensAt: toIso(f.opens),
    registrationClosesAt: toIso(f.closes),
    startsAt: toIso(f.starts),
    endsAt: toIso(f.ends),
    capacity: f.capacity.trim() === '' ? null : Number(f.capacity),
    eligibility: { ...(f.minAge.trim() === '' ? {} : { minAccountAgeDays: Number(f.minAge) }), ...(f.mustHavePlayed ? { mustHavePlayed: true } : {}) },
    prizes: f.prizes.map((p) => ({ rank: Number(p.rank), tickets: Number(p.tickets || 0), ...(p.itemId ? { itemId: p.itemId } : {}) })),
    major: f.major,
    inviteOnly: f.inviteOnly,
  };
}

/** The whole definition of an event. Used to create one, and to change one while it is still a draft. */
function EventForm({
  event,
  games,
  onSaved,
}: {
  readonly event: Detail | null;
  readonly games: platform.StaffEventsResponse['games'];
  readonly onSaved: (slug: string) => void;
}): ReactElement {
  const [f, setF] = useState<Fields>(() => fieldsOf(event, games[0]?.id ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shop = useApi<platform.ShopResponse>('/api/v1/shop');
  const set = (patch: Partial<Fields>): void => setF({ ...f, ...patch });
  const setPrize = (index: number, patch: Partial<PrizeField>): void => set({ prizes: f.prizes.map((p, i) => (i === index ? { ...p, ...patch } : p)) });

  async function save(): Promise<void> {
    setBusy(true);
    setError('');
    const res = await api<{ slug: string }>(event ? 'PATCH' : 'POST', event ? `/api/v1/staff/events/${seg(event.slug)}` : '/api/v1/staff/events', commandOf(f));
    setBusy(false);
    if (res.ok && res.data) onSaved(res.data.slug);
    else setError(res.message);
  }

  const time = (label: string, key: 'opens' | 'closes' | 'starts' | 'ends'): ReactElement => (
    <label className="ac-field">
      <span>{label}</span>
      <input className="ac-input" type="datetime-local" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} required />
    </label>
  );

  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="ac-field ad-span">
        <span>Title</span>
        <input className="ac-input" value={f.title} onChange={(e) => set({ title: e.target.value })} minLength={3} maxLength={60} required />
      </label>
      <label className="ac-field ad-span">
        <span>What it is, in a line or two</span>
        <textarea className="ac-input" value={f.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} />
      </label>
      <label className="ac-field">
        <span>Format</span>
        <select className="ac-input" value={f.format} onChange={(e) => set({ format: e.target.value as platform.EventFormat })}>
          <option value="leaderboard">Leaderboard: most points in the window</option>
          <option value="bracket">Bracket: single elimination</option>
        </select>
      </label>
      <label className="ac-field">
        <span>Who enters</span>
        <select className="ac-input" value={f.entryKind} onChange={(e) => set({ entryKind: e.target.value as platform.EventEntryKind })}>
          <option value="solo">Players, one by one</option>
          <option value="guild">Guilds, as teams</option>
        </select>
      </label>
      <label className="ac-field">
        <span>Game</span>
        <select className="ac-input" value={f.gameId} onChange={(e) => set({ gameId: e.target.value })}>
          {f.format === 'bracket' ? <option value="">No game (played off the platform)</option> : null}
          {games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <span className="ac-hint">A leaderboard counts plays of this game. A bracket only names it.</span>
      </label>
      <label className="ac-field">
        <span>Room for (optional)</span>
        <input className="ac-input" type="number" inputMode="numeric" min={2} max={5000} value={f.capacity} onChange={(e) => set({ capacity: e.target.value })} placeholder={f.format === 'bracket' ? '256 at most' : '5,000 at most'} />
      </label>
      {time('Entries open', 'opens')}
      {time('Entries close', 'closes')}
      {time('Starts', 'starts')}
      {time('Ends', 'ends')}
      <label className="ac-field">
        <span>Account at least this many days old (optional)</span>
        <input className="ac-input" type="number" inputMode="numeric" min={0} max={365} value={f.minAge} onChange={(e) => set({ minAge: e.target.value })} />
      </label>
      <div>
        <label className="ac-check">
          <input type="checkbox" checked={f.mustHavePlayed} onChange={(e) => set({ mustHavePlayed: e.target.checked })} />
          <span>
            Only players who already played the game
            <small>Keeps out accounts made just for the prize.</small>
          </span>
        </label>
        <label className="ac-check">
          <input type="checkbox" checked={f.major} onChange={(e) => set({ major: e.target.checked })} />
          <span>
            A major event
            <small>Entrants who turned on event texts may get one text shortly before it starts.</small>
          </span>
        </label>
        <label className="ac-check">
          <input type="checkbox" checked={f.inviteOnly} onChange={(e) => set({ inviteOnly: e.target.checked })} />
          <span>
            Invite only
            <small>Players need an access code to enter. Make the codes once it is published or before.</small>
          </span>
        </label>
      </div>

      <fieldset className="ad-prizes ad-span">
        <legend className="ac-legend">Prizes</legend>
        <p className="ad-locked">
          <Sprite name="lock" size={16} /> Entry is free and prizes are tickets and items. There is no cash, here or anywhere.
        </p>
        {f.format === 'bracket' ? <p className="ac-hint">A bracket has a 1st, a 2nd, two 3rds (the semifinal losers) and four 5ths (the quarterfinal losers).</p> : null}
        {f.prizes.map((prize, index) => (
          <div key={index} className="ad-prize">
            <label className="ac-field">
              <span>Place</span>
              <input className="ac-input" type="number" inputMode="numeric" min={1} max={8} value={prize.rank} onChange={(e) => setPrize(index, { rank: e.target.value })} required />
            </label>
            <label className="ac-field">
              <span>Tickets</span>
              <input className="ac-input" type="number" inputMode="numeric" min={0} max={100000} value={prize.tickets} onChange={(e) => setPrize(index, { tickets: e.target.value })} />
            </label>
            <label className="ac-field">
              <span>Item (optional)</span>
              <select className="ac-input" value={prize.itemId} onChange={(e) => setPrize(index, { itemId: e.target.value })}>
                <option value="">No item</option>
                {/* A prize already saved stays selectable even if the shop no longer lists it. */}
                {prize.itemId && !shop.data?.items.some((item) => item.id === prize.itemId) ? <option value={prize.itemId}>{prize.itemId}</option> : null}
                {shop.data?.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.kind})
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => set({ prizes: f.prizes.filter((_, i) => i !== index) })} aria-label={`Remove the prize for place ${prize.rank}`}>
              <Sprite name="cross" size={14} />
            </button>
          </div>
        ))}
        {f.prizes.length < 8 ? (
          <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => set({ prizes: [...f.prizes, { rank: String(f.prizes.length + 1), tickets: '', itemId: '' }] })}>
            <Sprite name="plus" size={14} /> Add a place
          </button>
        ) : null}
      </fieldset>

      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ac-actions ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          {busy ? 'Saving…' : event ? 'Save the draft' : 'Create as a draft'}
        </button>
        <span className="ac-hint">Nobody sees a draft until it is published. After that it cannot be edited, only cancelled.</span>
      </div>
    </form>
  );
}

// ---- Every event of the university ---------------------------------------------------------------------

function DeskEvents(): ReactElement {
  const { player } = usePlayer();
  const router = useRouter();
  const events = useApi<platform.StaffEventsResponse>('/api/v1/staff/events');
  // Read the clock once: "in 3 hours" stays put while the page is open.
  const [now] = useState(() => Date.now());
  const data = events.data;
  return (
    <Gate loading={data === undefined} error={events.error}>
      {data ? (
        <>
          {data.paidEventsEnabled ? null : (
            <p className="ad-locked">
              <Sprite name="lock" size={16} /> Entry fees and cash prizes are switched off. No request can switch them on.
            </p>
          )}
          {player && isAdmin(player.role) ? (
            <details className="ac-card ac-staff">
              <summary>
                <strong>New event</strong>
                <span className="ac-staff-facts">
                  <span>starts as a draft</span>
                </span>
              </summary>
              <EventForm event={null} games={data.games} onSaved={(slug) => router.push(`/admin/events/${seg(slug)}`)} />
            </details>
          ) : (
            <p className="ac-dim ac-small">An admin sets up, publishes and cancels events. You can look after entrants, record matches and make results final.</p>
          )}
          {data.events.length === 0 ? (
            <Empty icon="flag" title="No events yet">
              The first one starts as a draft that only staff can see.
            </Empty>
          ) : (
            <ul className="ev-list">
              {data.events.map((event) => (
                <li key={event.slug} className="ad-event">
                  <span className="ad-state" data-state={event.state}>
                    {STATE_LABEL[event.state]}
                  </span>
                  <EventCard event={event} now={now} href={`/admin/events/${seg(event.slug)}`} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </Gate>
  );
}

// ---- One event, run from the desk ----------------------------------------------------------------------

/** Who won a match, with the score when there is one. Also corrects a result that was recorded wrong. */
function MatchReport({ match, names, at, act, busy }: { readonly match: platform.EventMatch; readonly names: readonly [string, string]; readonly at: string; readonly act: Act; readonly busy: boolean }): ReactElement {
  const [scoreA, setScoreA] = useState(match.scoreA?.toString() ?? '');
  const [scoreB, setScoreB] = useState(match.scoreB?.toString() ?? '');
  const report = (winner: string | undefined, name: string): void => {
    if (!winner) return;
    const scores = scoreA.trim() !== '' && scoreB.trim() !== '' ? { scoreA: Number(scoreA), scoreB: Number(scoreB) } : {};
    void act(`m${match.round}.${match.slot}`, 'POST', `${at}/matches/${match.round}/${match.slot}`, { winner, ...scores }, `${name} goes through.`);
  };
  const form = (
    <span className="ad-match">
      <span className="ad-match-scores">
        <input className="ac-input" type="number" inputMode="numeric" min={0} value={scoreA} onChange={(e) => setScoreA(e.target.value)} aria-label={`Score of ${names[0]}`} placeholder="–" />
        <input className="ac-input" type="number" inputMode="numeric" min={0} value={scoreB} onChange={(e) => setScoreB(e.target.value)} aria-label={`Score of ${names[1]}`} placeholder="–" />
        <span className="ac-hint">Scores are optional.</span>
      </span>
      <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={() => report(match.a, names[0])}>
        {names[0]} won
      </button>
      <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={() => report(match.b, names[1])}>
        {names[1]} won
      </button>
    </span>
  );
  return match.status === 'decided' ? (
    <details className="ad-match-fix">
      <summary>Correct this result</summary>
      {form}
    </details>
  ) : (
    form
  );
}

function Run({ event, games, reload }: { readonly event: Detail; readonly games: platform.StaffEventsResponse['games']; readonly reload: () => void }): ReactElement {
  const { player } = usePlayer();
  const admin = player ? isAdmin(player.role) : false;
  const { busy, said, act } = useAct(reload);
  const { ask, dialog } = useAsk();
  const at = `/api/v1/staff/events/${seg(event.slug)}`;
  const over = event.state === 'completed' || event.state === 'cancelled';
  const byId = new Map(event.entrants.map((e) => [e.id, e]));
  const bracketDone = event.bracket !== undefined && event.bracket.matches.every((m) => m.status === 'decided');
  const canFinalize = !over && event.state !== 'draft' && (event.format === 'bracket' ? bracketDone : event.state === 'ended');

  const entry = (entrant: platform.EventEntrant, status: 'disqualified' | 'forfeit' | 'registered'): void =>
    ask({
      title: `${status === 'disqualified' ? 'Disqualify' : status === 'forfeit' ? 'Record a forfeit for' : 'Reinstate'} ${nameOf(entrant)}?`,
      body:
        status === 'registered'
          ? 'They are back in, as if it had not happened.'
          : status === 'forfeit'
            ? 'They are out of this event. In a bracket, the match they are in goes to the other side.'
            : 'They are out of this event and win nothing. In a bracket, the match they are in goes to the other side.',
      action: status === 'disqualified' ? 'Disqualify' : status === 'forfeit' ? 'Forfeit' : 'Reinstate',
      ...(status === 'registered' ? {} : { tone: 'bad' as const }),
      reason: 'Why (the entrant can read this)',
      run: (note) => act(entrant.id, 'POST', `${at}/entries/${seg(entrant.id)}`, { status, note }, `${nameOf(entrant)}: done.`),
    });

  return (
    <>
      <div className="ad-run">
        <span className="ad-state" data-state={event.state}>
          {STATE_LABEL[event.state]}
        </span>
        <span className="ac-dim">
          {event.entries.toLocaleString('en-US')} in{event.capacity ? ` of ${event.capacity.toLocaleString('en-US')}` : ''} · {event.format === 'bracket' ? 'Bracket' : 'Leaderboard'} · {event.entryKind === 'guild' ? 'Guilds' : 'Solo'}
        </span>
        <div className="ac-actions">
          {event.state === 'draft' ? null : (
            <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/events/${seg(event.slug)}`}>
              See it as players do
            </Link>
          )}
          {event.state === 'draft' && admin ? (
            <button
              type="button"
              className="ac-btn ac-btn--small"
              disabled={busy !== null}
              onClick={() =>
                ask({
                  title: `Publish ${event.title}?`,
                  body: 'Players can see it and enter when entries open. It cannot be edited after this, only cancelled.',
                  action: 'Publish',
                  run: () => act('publish', 'POST', `${at}/publish`, undefined, 'Published.'),
                })
              }
            >
              Publish
            </button>
          ) : null}
          {canFinalize ? (
            <button
              type="button"
              className="ac-btn ac-btn--small"
              disabled={busy !== null}
              onClick={() =>
                ask({
                  title: 'Make the results final?',
                  body: 'Places are fixed, every prize is paid once and the entrants are told. This cannot be undone.',
                  action: 'Make final',
                  run: () => act('finalize', 'POST', `${at}/finalize`, undefined, 'Results are final. Prizes are paid.'),
                })
              }
            >
              Make results final
            </button>
          ) : null}
          {!over && admin ? (
            <button
              type="button"
              className="ac-btn ac-btn--small ac-btn--bad"
              disabled={busy !== null}
              onClick={() =>
                ask({
                  title: `Cancel ${event.title}?`,
                  body: 'Nobody wins anything and every entrant is told. This cannot be undone.',
                  action: 'Cancel the event',
                  tone: 'bad',
                  reason: 'Why (kept on the record)',
                  run: (reason) => act('cancel', 'POST', `${at}/cancel`, { reason }, 'Cancelled.'),
                })
              }
            >
              Cancel event
            </button>
          ) : null}
        </div>
      </div>

      {event.state === 'ended' && event.format === 'leaderboard' ? <Notice>It is over. Check the standings below, deal with anyone who should not be there, then make the results final.</Notice> : null}

      {event.state === 'draft' ? (
        admin ? (
          <Section title="The draft">
            <div className="ac-card">
              <EventForm key={event.slug} event={event} games={games} onSaved={reload} />
            </div>
          </Section>
        ) : (
          <Notice>This is a draft. An admin finishes and publishes it.</Notice>
        )
      ) : null}

      {event.bracket ? (
        <Section title="Bracket">
          <Bracket
            bracket={event.bracket}
            entrants={event.entrants}
            action={(match) =>
              over || !match.a || !match.b || match.status === 'pending' ? null : (
                <MatchReport key={`${match.round}.${match.slot}.${match.winner ?? ''}`} match={match} names={[nameOf(byId.get(match.a)), nameOf(byId.get(match.b))]} at={at} act={act} busy={busy !== null} />
              )
            }
          />
        </Section>
      ) : null}

      {event.inviteOnly && !over ? <AccessCodes event={event} /> : null}

      {event.state === 'draft' ? null : (
        <Section title={`Entrants (${event.entrants.length.toLocaleString('en-US')})`}>
          {event.entrants.length === 0 ? (
            <Empty icon="flag" title="Nobody has entered yet" />
          ) : (
            <ul className="ac-rows">
              {event.entrants.map((entrant) => (
                <li key={entrant.id} className="ac-row ad-entrant">
                  {entrant.rank ? <span className="ac-rank">{entrant.rank}</span> : null}
                  {entrant.card ? <PlayerChip card={entrant.card} /> : <strong className="ad-grow">{nameOf(entrant)}</strong>}
                  <span className="ac-row-end">
                    {entrant.score !== undefined ? <span className="ac-score">{entrant.score.toLocaleString('en-US')}</span> : null}
                    {entrant.rank && event.state === 'completed' ? <span className="ac-dim ac-small">{ordinal(entrant.rank)}</span> : null}
                    {entrant.status === 'registered' ? null : <span className="ev-out">{entrant.status === 'forfeit' ? 'Forfeit' : 'Disqualified'}</span>}
                    {over ? null : entrant.status === 'registered' ? (
                      <>
                        <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => entry(entrant, 'forfeit')}>
                          Forfeit
                        </button>
                        <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy !== null} onClick={() => entry(entrant, 'disqualified')}>
                          Disqualify
                        </button>
                      </>
                    ) : (
                      <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => entry(entrant, 'registered')}>
                        Reinstate
                      </button>
                    )}
                  </span>
                  {entrant.note ? <p className="ad-entrant-note">“{entrant.note}”</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      <Toast said={said} />
      {dialog}
    </>
  );
}

/** An invite-only event's codes: make one (shown once), see how far each has gone, revoke one. */
function AccessCodes({ event }: { readonly event: Detail }): ReactElement {
  const at = `/api/v1/staff/events/${seg(event.slug)}/codes`;
  const codes = useApi<platform.StaffEventCodesResponse>(at);
  const { busy, said, act } = useAct(codes.reload);
  const [uses, setUses] = useState('1');
  const [expires, setExpires] = useState(() => toField(event.registrationClosesAt));
  const [made, setMade] = useState<platform.StaffEventCodeCreated | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  // The server's clock when the page was read, like the rest of the desk.
  const now = Date.parse(event.now);

  return (
    <Section title="Access codes">
      <div className="ac-card ad-codes">
        <form
          className="ac-form ad-code-form"
          onSubmit={(e) => {
            e.preventDefault();
            setCopied(null);
            void act<platform.StaffEventCodeCreated>('make', 'POST', at, { maxUses: Number(uses), expiresAt: toIso(expires) } satisfies platform.StaffEventCodeCommand, (data) => {
              setMade(data);
              return 'Code made. Copy it now: it is not shown again.';
            });
          }}
        >
          <label className="ac-field">
            <span>Lets in (people or guilds)</span>
            <input className="ac-input" type="number" inputMode="numeric" min={1} max={5000} value={uses} onChange={(e) => setUses(e.target.value)} required />
          </label>
          <label className="ac-field">
            <span>Stops working</span>
            <input className="ac-input" type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} required />
          </label>
          <button type="submit" className="ac-btn" disabled={busy !== null}>
            {busy === 'make' ? 'Making…' : 'Make a code'}
          </button>
        </form>
        {made ? (
          <div className="ad-code-made">
            <code className="ad-code">{made.code}</code>
            <button
              type="button"
              className="ac-btn ac-btn--small"
              onClick={() =>
                void navigator.clipboard.writeText(made.code).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <span className="ac-hint">
              Lets in {made.maxUses.toLocaleString('en-US')} · only a fingerprint of it is kept, so this is the one time you can see it.
            </span>
            {copied === false ? <Notice tone="bad">Could not copy. Select the code and copy it yourself.</Notice> : null}
          </div>
        ) : null}
        <Gate loading={codes.data === undefined} error={codes.error}>
          {codes.data && codes.data.codes.length > 0 ? (
            <ul className="ac-rows">
              {codes.data.codes.map((c) => {
                const state = c.revokedAt ? 'Revoked' : Date.parse(c.expiresAt) <= now ? 'Expired' : c.uses >= c.maxUses ? 'Used up' : 'Working';
                return (
                  <li key={c.id} className="ac-row">
                    <span className="ad-grow">
                      <strong>
                        {c.uses.toLocaleString('en-US')} of {c.maxUses.toLocaleString('en-US')} used
                      </strong>
                      <span className="ac-dim ac-small"> · until {new Date(c.expiresAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </span>
                    <span className="ac-row-end">
                      <span className={state === 'Working' ? 'ev-in' : 'ev-out'}>{state}</span>
                      {state === 'Working' ? (
                        <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => void act(c.id, 'POST', `${at}/${seg(c.id)}/revoke`, undefined, 'Revoked. Anyone already in stays in.')}>
                          Revoke
                        </button>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty icon="lock" title="No codes yet">
              Nobody can enter until you make one.
            </Empty>
          )}
        </Gate>
      </div>
      <Toast said={said} />
    </Section>
  );
}

export function DeskEvent(): ReactElement {
  const { slug } = useParams<{ slug: string }>();
  const { player } = usePlayer();
  const staff = player !== null && player !== undefined && player.role !== 'participant';
  const event = useApi<Detail>(staff ? `/api/v1/events/${seg(slug)}` : null);
  const all = useApi<platform.StaffEventsResponse>(staff ? '/api/v1/staff/events' : null);
  return (
    <DeskRoom title={event.data?.title ?? 'Event'} lede="Run it from here. Every step goes on the record." icon="flag">
      <p className="ad-crumbs">
        <Link href="/admin/events">All events</Link>
      </p>
      <Gate loading={event.data === undefined || all.data === undefined} error={event.error || all.error}>
        {event.data && all.data ? <Run event={event.data} games={all.data.games} reload={event.reload} /> : null}
      </Gate>
    </DeskRoom>
  );
}

/** The events room of the desk: every event, and a way to set up a new one. */
export function DeskEventsRoom(): ReactElement {
  return (
    <DeskRoom title="Events" lede="Free to enter, always. Prizes are tickets and items." icon="flag">
      <DeskEvents />
    </DeskRoom>
  );
}
