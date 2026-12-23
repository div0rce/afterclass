'use client';

// apps/web — staff notes for the feed (docs/FEED.md §3a): one short line an admin writes for their
// own campus, shown as a card in every catch-up between two times. It is the only text on the feed a
// person typed, so the page shows exactly what a player will read and keeps every note it ever sent.
import './admin.css';
import { useEffect, useState, type ReactElement } from 'react';
import { feed } from '@quad/core';
import { api, useApi } from './api';
import { isAdmin } from './desk';
import { Table } from './desk-growth';
import { usePlayer } from './player';
import { Empty, Notice, Section } from './ui';

const DAYS = [1, 3, 7] as const;
const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Where a note stands at `now`: waiting, showing, or over (run out or ended by hand). */
export function noteState(note: Pick<feed.NoteRow, 'startsAt' | 'endsAt' | 'endedAt'>, now: number): 'soon' | 'on' | 'over' {
  if (note.endedAt !== null || Date.parse(note.endsAt) <= now) return 'over';
  return Date.parse(note.startsAt) > now ? 'soon' : 'on';
}

const STATE = { soon: 'Waiting', on: 'Showing', over: 'Over' } as const;

/** The notes of this campus. Only an admin writes one or takes one down, as the API holds it; a moderator reads the list. */
export function FeedNotes(): ReactElement {
  const { player } = usePlayer();
  const admin = player ? isAdmin(player.role) : false;
  const loaded = useApi<{ notes: feed.NoteRow[] }>('/api/v1/staff/feed/notes');
  const [line, setLine] = useState('');
  const [href, setHref] = useState('');
  const [days, setDays] = useState<number>(DAYS[0]);
  const [said, setSaid] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const notes = loaded.data?.notes ?? [];
  // The clock moves when the list does and every half minute, so a note just sent reads Showing and one that ran out reads Over.
  const list = loaded.data;
  useEffect(() => {
    const tick = (): void => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [list]);

  async function send(): Promise<void> {
    setBusy(true);
    const res = await api('POST', '/api/v1/staff/feed/notes', { line: line.trim(), ...(href.trim() ? { href: href.trim() } : {}), endsAt: new Date(Date.now() + days * 86_400_000).toISOString() });
    setBusy(false);
    setSaid(res.ok ? { tone: 'good', text: 'The note is on the feed.' } : { tone: 'bad', text: res.message });
    if (res.ok) {
      setLine('');
      setHref('');
      loaded.reload();
    }
  }

  async function end(id: string): Promise<void> {
    const res = await api('POST', `/api/v1/staff/feed/notes/${encodeURIComponent(id)}/end`);
    setSaid(res.ok ? { tone: 'good', text: 'The note is off the feed.' } : { tone: 'bad', text: res.message });
    if (res.ok) loaded.reload();
  }

  return (
    <Section title="Feed notes">
      {admin ? (
        <form
          className="ad-note"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <label className="ac-field">
            <span>
              One line for every player on this campus ({line.length}/{feed.NOTE_MAX})
            </span>
            <input className="ac-input" value={line} onChange={(event) => setLine(event.target.value)} maxLength={feed.NOTE_MAX} required />
          </label>
          <label className="ac-field">
            <span>Page it opens, if any</span>
            <input className="ac-input" value={href} onChange={(event) => setHref(event.target.value)} placeholder="/events" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={120} pattern="/[A-Za-z0-9/_\-]*" />
          </label>
          <label className="ac-field">
            <span>Shows for</span>
            <select className="ac-input" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? '1 day' : `${d} days`}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="ac-btn" disabled={busy || line.trim() === ''}>
            Put it on the feed
          </button>
        </form>
      ) : null}
      {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
      {loaded.error ? <Notice tone="bad">{loaded.error}</Notice> : null}
      {loaded.data && notes.length === 0 ? (
        <Empty icon="bolt" title="No notes yet">
          A note is the first thing staff say to a whole campus. Players see one at a time, the newest.
        </Empty>
      ) : null}
      {notes.length > 0 ? (
        <Table
          head={['Note', 'From', 'Until', 'State', '']}
          rows={notes.map((note) => {
            const state = noteState(note, now);
            return {
              key: note.id,
              cells: [
                <span key="l">
                  {note.line}
                  {note.href ? <span className="ac-dim"> {note.href}</span> : null}
                </span>,
                <span key="f">{WHEN.format(new Date(note.startsAt))}</span>,
                <span key="u">{WHEN.format(new Date(note.endedAt ?? note.endsAt))}</span>,
                <span key="s">{STATE[state]}</span>,
                state === 'over' || !admin ? (
                  <span key="e" />
                ) : (
                  <button key="e" type="button" className="ac-btn ac-btn--quiet" onClick={() => void end(note.id)}>
                    Take it down
                  </button>
                ),
              ],
            };
          })}
        />
      ) : null}
    </Section>
  );
}
