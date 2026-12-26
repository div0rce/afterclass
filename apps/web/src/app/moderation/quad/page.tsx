'use client';

// apps/web — Quad's game controls, for admins. One plain page: the emergency switch, what is running
// and coming, start or schedule an event, every ability and event on or off, the numbers within their
// bounds, and what the director decided. The server enforces the admin role and the bounds and audits
// every change (docs/GAMEPLAY.md, docs/API.md); a non-admin sees one line and no controls.
import '@/moderation/quad-admin.css';

import { useCallback, useEffect, useState } from 'react';
import { gameplay } from '@quad/core';
import { GameMe } from '@/components/game-bar';
import { AppBar } from '@/components/ui/app-bar';
import { useTenant } from '@/components/tenant-provider';
import { api, useApi } from '@/platform/api';
import { SWITCHES, fieldGroups, localToIso, patchAt, rulesPatch, valueAt } from '@/moderation/quad-admin';
import { Bones } from '@/platform/bones';

const when = (ms: number): string => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const clock = (ms: number): string => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const day = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** Who started an event, in words: the schedule runs itself. */
const by = (source: gameplay.EventSource): string => (source === 'schedule' ? 'automatic' : source);

/**
 * Running and one-off events each get a row. A schedule that repeats (Power Hour, every day) is folded
 * into one row for its next occurrence, so two weeks of identical rows never bury the controls.
 */
function listed(running: readonly gameplay.GameEvent[], upcoming: readonly gameplay.GameEvent[]): { event: gameplay.GameEvent; repeats: boolean }[] {
  const scheduled = upcoming.filter((e) => e.source === 'schedule');
  const seen = new Set<string>();
  const folded = scheduled.flatMap((e) => {
    if (seen.has(e.kind)) return [];
    seen.add(e.kind);
    return [{ event: e, repeats: scheduled.filter((o) => o.kind === e.kind).length > 1 }];
  });
  return [...running.map((event) => ({ event, repeats: false })), ...upcoming.filter((e) => e.source !== 'schedule').map((event) => ({ event, repeats: false })), ...folded];
}

export default function QuadAdminPage(): React.ReactElement {
  const tenant = useTenant();
  const { data, error, status, reload } = useApi<gameplay.AdminOverview>('/api/v1/admin/quad');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [kind, setKind] = useState<string>(gameplay.TRIGGERABLE_EVENTS[0] ?? 'frenzy');
  const [startsAt, setStartsAt] = useState('');
  const [major, setMajor] = useState(false);
  const [seasonEnd, setSeasonEnd] = useState('');
  const [rally, setRally] = useState({ handle: '', hours: '24' });

  // What is running changes without anyone pressing anything here.
  useEffect(() => {
    const id = setInterval(reload, 15_000);
    return () => clearInterval(id);
  }, [reload]);

  // One change at a time, each its own idempotent command; the page then shows what the server holds.
  const send = useCallback(
    async (method: 'POST' | 'PUT', path: string, body: unknown, done: string): Promise<boolean> => {
      setBusy(true);
      const res = await api<unknown>(method, `/api/v1/admin/quad${path}`, body, { 'idempotency-key': crypto.randomUUID() });
      setBusy(false);
      const reasons = res.details?.['errors'];
      setSaid(res.ok ? done : Array.isArray(reasons) ? reasons.join(' ') : res.message);
      reload();
      return res.ok;
    },
    [reload],
  );

  if (!data) {
    // Not an admin, signed out or still loading: the bar is still there with the way back and the way to
    // sign in, so the page is never a dead end.
    return (
      <main className="quad-page quad-admin">
        <div className="quad-panel">
          <AppBar tenantLabel={tenant?.title ?? null} right={<GameMe />} />
          <div className="quad-admin__body">
            {data === undefined ? <Bones /> : <p role="status">{status === 401 ? 'Sign in as an admin to see the game controls.' : status === 403 ? 'The game controls are for admins.' : error}</p>}
          </div>
        </div>
      </main>
    );
  }

  const { rules, bounds } = data;
  const off = !rules.enabled;
  const saveNumbers = async (): Promise<void> => {
    const { patch, error: reason } = rulesPatch(rules, bounds, drafts);
    if (reason) setSaid(reason);
    else if (!patch) setSaid('Nothing changed.');
    else if (await send('PUT', '/rules', patch, 'Saved.')) setDrafts({});
  };
  const startIso = localToIso(startsAt);
  const endIso = localToIso(seasonEnd);
  const rows = listed(data.running, data.upcoming);

  return (
    <main className="quad-page quad-admin">
      <p className="quad-board-label">Moderation / Quad game controls</p>
      <div className="quad-panel">
        <AppBar tenantLabel={tenant?.title ?? null} right={
            <>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the staff desk is on Afterclass's address, not this game's (routes.ts): a router link fetches it from here and is refused */}
              <a href="/admin">◂ Staff desk</a>
              <a href="/moderation">Reports ▸</a>
            </>
          } />
        <div className="quad-admin__body">
          <p role="status" aria-live="polite" className="quad-admin__said">
            {said}
          </p>

          <section>
            <h1>Game controls</h1>
            <p>
              {data.canvasId ? `${data.connected} signed-in player${data.connected === 1 ? '' : 's'} connected to this server.` : 'There is no active canvas.'} Every change here is
              recorded with your name.
            </p>
            <div className="quad-admin__switch" data-off={off ? '' : undefined}>
              <div>
                <h2>{off ? 'Arcade rules are OFF' : 'Arcade rules are on'}</h2>
                <p>{off ? 'Everyone has the plain cooldown: one pixel, then wait. No power-ups, no events.' : 'The emergency switch drops everyone to the plain cooldown at once: one pixel, then wait.'}</p>
              </div>
              <button type="button" className="quad-btn" disabled={busy} onClick={() => void send('POST', '/emergency', { on: !off }, off ? 'Arcade rules are back on.' : 'Arcade rules are off. Plain cooldown for everyone.')}>
                {off ? 'Switch back on' : 'Emergency: switch off'}
              </button>
            </div>
          </section>

          <section>
            <h2>Running and coming up</h2>
            {rows.length === 0 ? (
              <p>Nothing is running or scheduled.</p>
            ) : (
              <ul className="quad-admin__list">
                {rows.map(({ event, repeats }) => (
                  <li key={event.id}>
                    <b>{gameplay.EVENT_NAMES[event.kind]}</b>
                    <span>
                      {event.startsAt <= data.now
                        ? `running until ${clock(event.endsAt)}`
                        : repeats
                          ? `daily ${clock(event.startsAt)} to ${clock(event.endsAt)}, next ${day(event.startsAt)}`
                          : `${when(event.startsAt)} to ${clock(event.endsAt)}`}{' '}
                      · {by(event.source)}
                      {event.major ? ' · major' : ''}
                    </span>
                    {event.source !== 'schedule' && (
                      <button type="button" className="quad-btn" disabled={busy} onClick={() => void send('POST', `/events/${encodeURIComponent(event.id)}/cancel`, {}, 'Event called off.')}>
                        Call off
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {off ? <p>Switch arcade rules back on to start an event.</p> : null}
            <form
              className="quad-admin__row"
              onSubmit={(e) => {
                e.preventDefault();
                void send('POST', '/events', { kind, ...(startIso ? { startsAt: startIso } : {}), ...(major ? { major: true } : {}) }, startIso ? 'Event scheduled.' : 'Event started.');
              }}
            >
              <label>
                Event
                <select disabled={off} value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
                  {gameplay.TRIGGERABLE_EVENTS.map((k) => (
                    <option key={k} value={k}>
                      {gameplay.EVENT_NAMES[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Start (your time; empty = now)
                <input type="datetime-local" disabled={off} value={startsAt} onChange={(e) => setStartsAt(e.currentTarget.value)} />
              </label>
              <label className="quad-admin__check">
                <input type="checkbox" disabled={off} checked={major} onChange={(e) => setMajor(e.currentTarget.checked)} />
                Major: text players who asked for event texts
              </label>
              <button type="submit" className="quad-btn quad-btn--primary" disabled={busy || off || !data.canvasId}>
                {startIso ? 'Schedule' : 'Start now'}
              </button>
            </form>
          </section>

          <section>
            <h2>Season end</h2>
            <p>{data.endsAt ? `This canvas ends ${when(data.endsAt)}. The Finale counts back from then.` : 'No end is set, so there is no Finale.'}</p>
            <form
              className="quad-admin__row"
              onSubmit={(e) => {
                e.preventDefault();
                if (endIso) void send('PUT', '/season-end', { endsAt: endIso }, 'Season end set.');
              }}
            >
              <label>
                Ends (your time)
                <input type="datetime-local" value={seasonEnd} onChange={(e) => setSeasonEnd(e.currentTarget.value)} />
              </label>
              <button type="submit" className="quad-btn" disabled={busy || !endIso || !data.canvasId}>
                Set end
              </button>
              <button type="button" className="quad-btn" disabled={busy || !data.endsAt} onClick={() => void send('PUT', '/season-end', { endsAt: null }, 'Season end cleared.')}>
                Clear
              </button>
            </form>
          </section>

          <section>
            <h2>On and off</h2>
            <div className="quad-admin__grid">
              {SWITCHES.map(([path, label]) => {
                const on = valueAt(rules, path) === true;
                return (
                  <label key={path} className="quad-admin__check">
                    <input type="checkbox" checked={on} disabled={busy} onChange={() => void send('PUT', '/rules', patchAt(path, !on), `${label} is ${on ? 'off' : 'on'}.`)} />
                    {label}
                  </label>
                );
              })}
            </div>
          </section>

          <section>
            <h2>Numbers</h2>
            <p>Each number has a floor and a ceiling the server enforces. The defaults are shown under each field.</p>
            {fieldGroups(bounds).map((group) => (
              <fieldset key={group.title}>
                <legend>{group.title}</legend>
                <div className="quad-admin__grid">
                  {group.fields.map((f) => (
                    <label key={f.path}>
                      {f.label}
                      <input
                        type="number"
                        inputMode="decimal"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        value={drafts[f.path] ?? String(valueAt(rules, f.path))}
                        onChange={(e) => {
                          const value = e.currentTarget.value;
                          setDrafts((d) => ({ ...d, [f.path]: value }));
                        }}
                      />
                      <small>
                        {f.min} to {f.max} · default {String(valueAt(data.defaults, f.path))}
                      </small>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <button type="button" className="quad-btn quad-btn--primary" disabled={busy || Object.keys(drafts).length === 0} onClick={() => void saveNumbers()}>
              Save numbers
            </button>
          </section>

          <section>
            <h2>Rally by hand</h2>
            <p>For staff and testing. Players earn Rally by inviting three friends who play.</p>
            <form
              className="quad-admin__row"
              onSubmit={(e) => {
                e.preventDefault();
                void send('POST', '/rally', { handle: rally.handle.trim().replace(/^@/, ''), hours: Number(rally.hours) }, 'Rally granted.');
              }}
            >
              <label>
                Username
                <input value={rally.handle} autoCapitalize="none" autoCorrect="off" onChange={(e) => setRally({ ...rally, handle: e.currentTarget.value })} />
              </label>
              <label>
                Hours
                <input type="number" min={1} max={720} value={rally.hours} onChange={(e) => setRally({ ...rally, hours: e.currentTarget.value })} />
              </label>
              <button type="submit" className="quad-btn" disabled={busy || !rally.handle.trim() || !data.canvasId}>
                Grant
              </button>
            </form>
          </section>

          <section>
            <h2>What the director decided</h2>
            <p>Once a minute, at most one event, and never without a reason written down.</p>
            {data.decisions.length === 0 ? (
              <p>No decisions yet.</p>
            ) : (
              <div className="quad-admin__scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Minute</th>
                      <th>Did</th>
                      <th>Why</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.decisions.map((d) => (
                      <tr key={d.minute}>
                        <td>{when(d.minute)}</td>
                        <td>{d.fired && d.fired in gameplay.EVENT_NAMES ? gameplay.EVENT_NAMES[d.fired as gameplay.EventKind] : 'nothing'}</td>
                        <td>{d.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h2>Past events</h2>
            {data.history.length === 0 ? (
              <p>No events yet.</p>
            ) : (
              <div className="quad-admin__scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>When</th>
                      <th>By</th>
                      <th>Pixels</th>
                      <th>Players</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((row) => (
                      <tr key={row.event.id}>
                        <td>
                          {gameplay.EVENT_NAMES[row.event.kind]}
                          {row.cancelled ? ' (called off)' : ''}
                        </td>
                        <td>{when(row.event.startsAt)}</td>
                        <td>{by(row.event.source)}</td>
                        <td>{row.placements}</td>
                        <td>{row.players}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
