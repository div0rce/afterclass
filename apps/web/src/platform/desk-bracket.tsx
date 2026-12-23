'use client';

// apps/web — the staff Bracket room (docs/BRACKET.md §6): write the field, put it on, see how it ended.
// Nothing about a campus is in code, so the field is typed here: one entry a line, best seed first.
// Writing, starting and deleting are an admin's; a moderator can read.
import './admin.css';
import './desk-bracket.css';
import { useState, type ReactElement } from 'react';
import { platform, vote } from '@quad/core';
import { api, useApi } from './api';
import { BracketTree, type TreeMatchup } from './bracket-art';
import { DeskRoom, useAsk } from './desk';
import { usePlayer } from './player';
import { Toast, seg, useAct } from './social';
import { Empty, Gate, Notice, Section } from './ui';

interface StaffBrackets {
  readonly brackets: readonly vote.StaffBracket[];
  /** False while the bracket is switched off in the games file: a field can be written, nobody sees it. */
  readonly released: boolean;
}

const STATE_LABEL: Readonly<Record<vote.BracketStatus, string>> = { draft: 'Draft', live: 'On', done: 'Finished' };
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = (day: string): string => DAY.format(new Date(`${day}T12:00:00Z`));

/** The draw a field makes, before any vote: what the desk's picture shows. */
const draw = (entries: readonly vote.BracketEntry[]): TreeMatchup[] =>
  platform.buildBracket(entries.map((e) => e.id)).map((m) => ({ round: m.round, slot: m.slot, a: m.entryAId, b: m.entryBId, winner: null }));

/** The field as typed: one entry a line, `Name` or `Name | #rrggbb`. Blank lines are skipped. */
export function readField(text: string): Array<{ name: string; color?: string }> {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [name = '', color] = line.split('|').map((part) => part.trim());
      return color ? { name, color: color.toLowerCase() } : { name };
    });
}

/** The next Monday after `today` (a YYYY-MM-DD day), where a field of 32 has to start. */
export function nextMonday(today: string): string {
  const at = new Date(`${today}T12:00:00Z`);
  const ahead = ((8 - at.getUTCDay()) % 7) || 7;
  return new Date(at.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
}

function NewBracket({ onMade }: { readonly onMade: () => void }): ReactElement {
  const [title, setTitle] = useState('');
  const [startDay, setStartDay] = useState(() => nextMonday(new Date().toISOString().slice(0, 10)));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const entries = readField(text);
  const full = vote.roundsOf(entries.length) > 0;
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        void api('POST', '/api/v1/staff/bracket', { title, startDay, entries }).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          setTitle('');
          setText('');
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Name</span>
        <input className="ac-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={vote.TITLE_MAX} placeholder="Best of campus" required />
      </label>
      <label className="ac-field">
        <span>First day (a field of 32 starts on a Monday)</span>
        <input className="ac-input" type="date" value={startDay} onChange={(e) => setStartDay(e.target.value)} required />
      </label>
      <label className="ac-field">
        <span>The field, one a line, best seed first ({entries.length} so far; it takes {vote.FIELD_SIZES.join(', ')})</span>
        <textarea className="ac-input db-field" value={text} onChange={(e) => setText(e.target.value)} rows={12} placeholder={'The dining hall\nThe bus loop\nThe library steps\nThe quad'} required />
      </label>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="ac-actions">
        <button type="submit" className="ac-btn" disabled={busy || !full}>
          Save the draft
        </button>
      </div>
    </form>
  );
}

function BracketDesk(): ReactElement {
  const { player } = usePlayer();
  const admin = player?.role === 'admin' || player?.role === 'operator';
  const list = useApi<StaffBrackets>('/api/v1/staff/bracket');
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  const data = list.data;
  return (
    <>
      <Gate loading={data === undefined} error={list.error}>
        {data ? (
          <>
            {data.released ? null : <Notice tone="info">The bracket is switched off for this campus. A field can be written now; players see it once it is switched on.</Notice>}
            <Section title="Brackets">
              {data.brackets.length === 0 ? (
                <Empty icon="bracket" title="No bracket yet">
                  {admin ? 'Write the field below.' : 'An admin writes the first one.'}
                </Empty>
              ) : (
                <ul className="db-list">
                  {data.brackets.map((b) => (
                    <li key={b.id} className="db-bracket">
                      <div className="db-tree">
                        <BracketTree entries={b.entries} matchups={draw(b.entries)} />
                      </div>
                      <div className="db-facts">
                        <span className="ad-state" data-state={b.status === 'done' ? 'ended' : b.status}>
                          {STATE_LABEL[b.status]}
                        </span>
                        <p className="db-title">{b.title}</p>
                        <p className="db-when">
                          {b.entries.length} entries · starts {dayLabel(b.startDay)}
                        </p>
                        {b.status === 'done' ? (
                          <p className="db-when">
                            <strong>{b.winner ?? 'Nobody'}</strong> won · {(b.votes ?? 0).toLocaleString('en-US')} votes · {(b.voters ?? 0).toLocaleString('en-US')} players
                          </p>
                        ) : null}
                        {admin && b.status !== 'done' ? (
                          <div className="ac-actions">
                            {b.status === 'draft' ? (
                              <button
                                type="button"
                                className="ac-btn ac-btn--small"
                                disabled={busy !== null}
                                onClick={() =>
                                  ask({
                                    title: `Put "${b.title}" on?`,
                                    body: `Players see it at once and voting opens ${dayLabel(b.startDay)}. After that day starts it cannot be changed or taken down.`,
                                    action: 'Put it on',
                                    run: () => act(b.id, 'POST', `/api/v1/staff/bracket/${seg(b.id)}/publish`, {}, 'It is on.'),
                                  })
                                }
                              >
                                Put it on
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="ac-btn ac-btn--small ac-btn--quiet"
                              disabled={busy !== null}
                              onClick={() =>
                                ask({
                                  title: `Delete "${b.title}"?`,
                                  body: 'The field goes with it. A bracket that has started stays.',
                                  action: 'Delete it',
                                  tone: 'bad',
                                  run: () => act(b.id, 'DELETE', `/api/v1/staff/bracket/${seg(b.id)}`, undefined, 'Deleted.'),
                                })
                              }
                            >
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            {admin ? (
              <Section title="New bracket">
                <NewBracket onMade={list.reload} />
              </Section>
            ) : null}
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

export function DeskBracketRoom(): ReactElement {
  return (
    <DeskRoom title="Bracket" lede="The field players vote down to one, a round a day." icon="bracket">
      <BracketDesk />
    </DeskRoom>
  );
}
