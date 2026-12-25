'use client';

// apps/web — the staff Daily room (docs/DAILY.md §6): how many days the prompt bank can fill, the
// answers players typed that were not on a list, the prompts themselves with what the entropy check
// made of each one that ran, the proven bank, and the game's days in counts. Writing and approving a
// prompt is an admin's; a moderator reads the bank and decides the review queue.
import './admin.css';
import './desk-daily.css';
import { useState, type ReactElement } from 'react';
import { daily } from '@quad/core';
import { api, useApi } from './api';
import { DeskRoom, useAsk } from './desk';
import { usePlayer } from './player';
import { Toast, seg, useAct } from './social';
import { Empty, Gate, Notice, Section } from './ui';

interface Bank {
  readonly fact: number;
  readonly opinion: number;
  readonly days: number;
}
interface PromptsResponse {
  readonly prompts: readonly daily.DailyPromptRow[];
  /** The whole bank by status, whatever the list shows of it. */
  readonly counts: Readonly<Record<daily.PromptStatus, number>>;
  readonly bank: Bank;
}

/** Most prompts one tab lists. The counts and the saved file cover the whole bank. */
export const LIST_MOST = 500;

/** Days of prompts the launch asks for before the game is turned on (the plan: 100 prompts, five a day). */
export const BANK_GOAL_DAYS = 20;

/**
 * The answers box as drafts: one answer a line, other spellings after a bar, split by commas.
 * `Hansel n Griddle | hansel, hansel and griddle`. Blank lines are skipped.
 */
export function parseAnswers(text: string): daily.DailyPromptDraft['answers'] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [label = '', rest = ''] = line.split('|', 2);
      const aliases = rest
        .split(',')
        .map((a) => a.trim())
        .filter((a) => a.length > 0);
      return aliases.length > 0 ? { label: label.trim(), aliases } : { label: label.trim() };
    });
}

/** What a prompt's last run measured, in words staff can act on. Null until it has run. */
export function ranLine(p: Pick<daily.DailyPromptRow, 'lastDay' | 'players' | 'entropyBits' | 'topShare' | 'check'>): string | null {
  if (p.lastDay === null || p.players === null) return null;
  const bits = p.entropyBits === null ? '' : `, ${p.entropyBits.toFixed(1)} bits`;
  const top = p.topShare === null ? '' : `, top answer ${Math.round(p.topShare * 100)}%`;
  // The check's own word, kept from the day it ran: a prompt staff retired later still reads as its day measured it.
  const verdict = p.check === null ? '' : p.check === 'proven' ? '. Passed the check' : p.check === 'thin' ? '. Too few answers to check' : '. Failed the check';
  return `Ran ${p.lastDay}: ${p.players.toLocaleString('en-US')} ${p.players === 1 ? 'player' : 'players'}${bits}${top}${verdict}`;
}

/** The bar a prompt's day is held to, in the words the page prints once. */
export const CHECK_RULE = `Passes at ${daily.KEEP_ENTROPY_BITS} bits or more with the top answer under ${Math.round(daily.KEEP_TOP_SHARE * 100)}%, once ${daily.KEEP_MIN_GIVEN} listed answers are in.`;

/** Most prompts a bank file holds (the most the save writes), and what one request of drafts may be: 200 drafts and well under the route's 1 MiB. */
export const BANK_MOST = daily.BANK_MOST;
export const BANK_BATCH = 200;
export const BANK_BATCH_BYTES = 600_000;

/** A bank as the requests that bring it in, in order: each within the API's count of drafts and its room for a request. */
export function batches<T>(list: readonly T[], size = BANK_BATCH, bytes = BANK_BATCH_BYTES): T[][] {
  const out: T[][] = [];
  let part: T[] = [];
  let held = 0;
  for (const item of list) {
    const weight = new TextEncoder().encode(JSON.stringify(item)).length + 1;
    if (part.length > 0 && (part.length >= size || held + weight > bytes)) {
      out.push(part);
      part = [];
      held = 0;
    }
    part.push(item);
    held += weight;
  }
  if (part.length > 0) out.push(part);
  return out;
}

/** A bank file as drafts, or why it cannot be read. The API checks every draft again. */
export function readBank(text: string): { readonly prompts: daily.DailyPromptDraft[] } | { readonly problem: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { problem: 'That file is not a saved bank.' };
  }
  const list = (parsed as { prompts?: unknown } | null)?.prompts;
  if (!Array.isArray(list) || list.length === 0) return { problem: 'That file holds no prompts.' };
  if (list.length > BANK_MOST) return { problem: `A bank file holds at most ${BANK_MOST} prompts.` };
  for (const [i, draft] of (list as daily.DailyPromptDraft[]).entries()) {
    const problem = draft && typeof draft === 'object' && typeof draft.text === 'string' ? daily.draftProblem(draft) : 'It is not a prompt.';
    if (problem) return { problem: `Prompt ${i + 1}: ${problem}` };
  }
  return { prompts: list as daily.DailyPromptDraft[] };
}

/** One day's row of the counts table: the steps the hit bar reads, and games begun from a shared result. */
export function dayRow(d: daily.DailyDayCounts): { readonly day: string; readonly started: number; readonly finished: number; readonly shared: number; readonly fromShare: number; readonly guests: number } {
  return { day: d.day, started: d.steps['started'] ?? 0, finished: d.steps['finished'] ?? 0, shared: d.steps['shared'] ?? 0, fromShare: d.sources['daily/share'] ?? 0, guests: d.steps['guest_started'] ?? 0 };
}

/** The bank as a calendar strip: one box per day it can fill, up to the launch goal. */
function BankMeter({ bank }: { readonly bank: Bank }): ReactElement {
  const boxes = Math.max(BANK_GOAL_DAYS, Math.min(bank.days, 60));
  return (
    <div className="dy-bank">
      <p className="dy-bank-days">
        <strong>{bank.days}</strong> {bank.days === 1 ? 'day' : 'days'} ready
      </p>
      <ol className="dy-bank-strip" aria-hidden="true">
        {Array.from({ length: boxes }, (_, i) => (
          <li key={i} data-full={i < bank.days ? '' : undefined} data-goal={i === BANK_GOAL_DAYS - 1 ? '' : undefined} />
        ))}
      </ol>
      <p className="dy-bank-note">
        {bank.fact} fact and {bank.opinion} opinion prompts approved and not yet asked. A day takes {daily.PROMPTS_PER_DAY - daily.OPINION_PROMPTS_PER_DAY} facts and {daily.OPINION_PROMPTS_PER_DAY} opinion.
        {bank.days < BANK_GOAL_DAYS ? ` ${BANK_GOAL_DAYS} days is the bar for launch.` : ''}
      </p>
    </div>
  );
}

function NewPrompt({ onMade }: { readonly onMade: () => void }): ReactElement {
  const [kind, setKind] = useState<daily.PromptKind>('fact');
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const listed = parseAnswers(answers);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        const draft: daily.DailyPromptDraft = { kind, text, answers: listed };
        // The same check the API runs, so a slip shows before the request.
        const problem = daily.draftProblem(draft);
        if (problem) return setError(problem);
        setBusy(true);
        setError('');
        void api('POST', '/api/v1/staff/daily/prompts', { prompts: [draft] }).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          setText('');
          setAnswers('');
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Kind</span>
        <select className="ac-input" value={kind} onChange={(e) => setKind(e.target.value as daily.PromptKind)}>
          <option value="fact">Fact: answers can be checked</option>
          <option value="opinion">Opinion: any listed answer is fair</option>
        </select>
      </label>
      <label className="ac-field ad-span">
        <span>Prompt (8 to 140 characters)</span>
        <input className="ac-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={140} placeholder="Name a dining hall on campus" required />
      </label>
      <label className="ac-field ad-span">
        <span>
          Answers, one a line. Other spellings after a bar. {listed.length} listed, {daily.MIN_ANSWERS} needed to approve.
        </span>
        <textarea className="ac-input dy-answers" value={answers} onChange={(e) => setAnswers(e.target.value)} rows={8} placeholder={'Busch Dining Hall | busch\nLivingston Dining Commons | livi, livingston'} required />
      </label>
      <p className="ac-hint ad-span">Never grief, health or a named person.</p>
      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Save as a draft
        </button>
      </div>
    </form>
  );
}

function Reviews(): ReactElement {
  const queue = useApi<{ reviews: readonly daily.DailyReviewRow[] }>('/api/v1/staff/daily/reviews');
  const { busy, said, act } = useAct(queue.reload);
  const [alias, setAlias] = useState<Readonly<Record<string, string>>>({});
  const rows = queue.data?.reviews ?? [];
  const decide = (r: daily.DailyReviewRow, how: { answerId: string } | { label: string } | null, done: string): void => void act(`${r.promptId}:${r.typed}`, 'POST', '/api/v1/staff/daily/reviews', { promptId: r.promptId, typed: r.typed, ...(how ?? {}) }, done);
  return (
    <>
      <Gate loading={queue.data === undefined} error={queue.error}>
        {rows.length === 0 ? (
          <Empty icon="eye" title="Nothing to review">
            Every answer players typed matched a list.
          </Empty>
        ) : (
          <ul className="dy-list">
            {rows.map((r) => {
              const key = `${r.promptId}:${r.typed}`;
              const listed = r.answers;
              return (
                <li key={key} className="dy-review">
                  <p className="dy-typed">
                    <strong>{r.typed}</strong>
                    <span>
                      {r.players.toLocaleString('en-US')} {r.players === 1 ? 'player' : 'players'} · {r.day}
                    </span>
                  </p>
                  <p className="dy-for">{r.prompt}</p>
                  <div className="ac-actions">
                    <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => decide(r, { label: r.typed }, 'Added as a new answer.')}>
                      Right: add it
                    </button>
                    {listed.length > 0 ? (
                      <>
                        <label className="dy-alias">
                          <span className="ac-sr">Same as a listed answer</span>
                          <select className="ac-input" value={alias[key] ?? ''} onChange={(e) => setAlias({ ...alias, [key]: e.target.value })}>
                            <option value="">Same as…</option>
                            {listed.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null || !alias[key]} onClick={() => decide(r, { answerId: alias[key] ?? '' }, 'Added as another spelling.')}>
                          Add spelling
                        </button>
                      </>
                    ) : null}
                    <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => decide(r, null, 'Dismissed.')}>
                      Wrong: dismiss
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Gate>
      <Toast said={said} />
    </>
  );
}

const STATUS_LABEL: Readonly<Record<daily.PromptStatus, string>> = { draft: 'Draft', approved: 'Approved', proven: 'Proven', retired: 'Retired' };

/** The game's last days in counts: who started, finished and shared, and how many games a shared result began. */
function Days(): ReactElement | null {
  const days = useApi<{ days: readonly daily.DailyDayCounts[] }>('/api/v1/staff/daily/days');
  const rows = (days.data?.days ?? []).map(dayRow);
  if (rows.length === 0) return null;
  return (
    <Section title="The last days">
      <div className="dy-days-wrap">
        <table className="dy-days">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Started</th>
              <th scope="col">Finished</th>
              <th scope="col">Shared</th>
              <th scope="col">From a share</th>
              <th scope="col">Guests</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row">{r.day}</th>
                <td>{r.started.toLocaleString('en-US')}</td>
                <td>{r.finished.toLocaleString('en-US')}</td>
                <td>{r.shared.toLocaleString('en-US')}</td>
                <td>{r.fromShare.toLocaleString('en-US')}</td>
                <td>{r.guests.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Save the proven bank as a file, and bring a saved bank in as drafts: how a bank moves to another year or campus. */
function BankFile({ proven, onMade }: { readonly proven: number; readonly onMade: () => void }): ReactElement {
  const [note, setNote] = useState<{ readonly tone: 'good' | 'bad'; readonly text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    setBusy(true);
    const res = await api<{ prompts: daily.DailyPromptDraft[] }>('GET', '/api/v1/staff/daily/proven');
    setBusy(false);
    if (!res.ok || !res.data) return setNote({ tone: 'bad', text: res.message });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' }));
    link.download = 'daily-proven-bank.json';
    link.click();
    URL.revokeObjectURL(link.href);
    setNote(null);
  };
  const bring = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const read = readBank(await file.text());
    if ('problem' in read) return setNote({ tone: 'bad', text: read.problem });
    setBusy(true);
    let added = 0;
    for (const prompts of batches(read.prompts)) {
      const res = await api('POST', '/api/v1/staff/daily/prompts', { prompts });
      if (!res.ok) {
        setBusy(false);
        if (added > 0) onMade();
        return setNote({ tone: 'bad', text: added > 0 ? `${res.message} The first ${added} were added as drafts; the rest were not.` : res.message });
      }
      added += prompts.length;
    }
    setBusy(false);
    setNote({ tone: 'good', text: `${added} ${added === 1 ? 'draft' : 'drafts'} added. Read each one before approving it.` });
    onMade();
  };
  return (
    <div className="dy-file">
      <div className="ac-actions">
        <button type="button" className="ac-btn ac-btn--small" disabled={busy || proven === 0} onClick={() => void save()}>
          Save the bank as a file
        </button>
        <label className="ac-btn ac-btn--small ac-btn--quiet dy-file-pick">
          Bring in a saved bank
          <input
            type="file"
            accept="application/json,.json"
            className="ac-sr"
            disabled={busy}
            onChange={(e) => {
              void bring(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </div>
  );
}

function DailyDesk(): ReactElement {
  const { player } = usePlayer();
  const admin = player?.role === 'admin';
  const [show, setShow] = useState<daily.PromptStatus>('draft');
  // Each tab asks for its own status, so a long bank of one kind never crowds another out of the list.
  const list = useApi<PromptsResponse>(`/api/v1/staff/daily/prompts?status=${show}&limit=${LIST_MOST}`);
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  // The last answer stays up while another tab loads, so the page does not blink.
  const [kept, setKept] = useState<PromptsResponse | null>(null);
  if (list.data && list.data !== kept) setKept(list.data);
  const data = list.data ?? kept ?? undefined;
  const turning = list.data === undefined && list.error === '';
  const shown = data?.prompts.filter((p) => p.status === show) ?? [];
  const count = (s: daily.PromptStatus): number => data?.counts[s] ?? 0;
  const setStatus = (p: daily.DailyPromptRow, status: daily.PromptStatus, done: string): unknown => act(p.id, 'POST', `/api/v1/staff/daily/prompts/${seg(p.id)}/status`, { status }, done);

  return (
    <>
      <Gate loading={data === undefined} error={list.error}>
        {data ? (
          <>
            <BankMeter bank={data.bank} />
            <Section title="Answers to review">
              <Reviews />
            </Section>
            <Section title="Prompts">
              <div className="dy-tabs" role="group" aria-label="Show prompts by status">
                {(['draft', 'approved', 'proven', 'retired'] as const).map((s) => (
                  <button key={s} type="button" className="ac-btn ac-btn--small ac-btn--quiet" aria-pressed={show === s} onClick={() => setShow(s)}>
                    {STATUS_LABEL[s]} · {count(s)}
                  </button>
                ))}
              </div>
              {show === 'proven' ? (
                <>
                  <p className="ac-hint">{CHECK_RULE}</p>
                  {admin ? <BankFile proven={count('proven')} onMade={list.reload} /> : null}
                </>
              ) : null}
              {!turning && count(show) > shown.length && shown.length > 0 ? (
                <p className="ac-hint">
                  The first {shown.length.toLocaleString('en-US')} of {count(show).toLocaleString('en-US')}.
                </p>
              ) : null}
              {shown.length === 0 && turning ? null : shown.length === 0 ? (
                <Empty icon="pencil" title={`No ${STATUS_LABEL[show].toLowerCase()} prompts`}>
                  {show === 'draft' ? (admin ? 'Write one below.' : 'An admin writes them.') : show === 'proven' ? 'A prompt lands here when its day passes the check.' : 'Nothing here yet.'}
                </Empty>
              ) : (
                <ul className="dy-list">
                  {shown.map((p) => {
                    const ran = ranLine(p);
                    const short = p.answers.length < daily.MIN_ANSWERS;
                    return (
                      <li key={p.id} className="dy-prompt" data-kind={p.kind}>
                        <p className="dy-kind">{p.kind === 'opinion' ? 'Opinion' : 'Fact'}</p>
                        <p className="dy-text">{p.text}</p>
                        <p className="dy-listed" data-short={short ? '' : undefined}>
                          {p.answers.length} answers{short ? `, ${daily.MIN_ANSWERS - p.answers.length} more to approve` : ''}: {p.answers.slice(0, 6).map((a) => a.label).join(', ')}
                          {p.answers.length > 6 ? '…' : ''}
                        </p>
                        {ran ? <p className="dy-ran">{ran}</p> : null}
                        {admin ? (
                          <div className="ac-actions">
                            {p.status === 'draft' ? (
                              <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null || short} onClick={() => void setStatus(p, 'approved', 'Approved. It joins the end of the line.')}>
                                Approve
                              </button>
                            ) : null}
                            {p.status === 'approved' && p.lastDay === null ? (
                              <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => void setStatus(p, 'draft', 'Back to a draft.')}>
                                Back to draft
                              </button>
                            ) : null}
                            {p.status === 'proven' ? (
                              <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => void act(p.id, 'POST', `/api/v1/staff/daily/prompts/${seg(p.id)}/reuse`, {}, 'Copied to a new draft.')}>
                                Use again
                              </button>
                            ) : null}
                            {p.status !== 'retired' ? (
                              <button
                                type="button"
                                className="ac-btn ac-btn--small ac-btn--quiet"
                                disabled={busy !== null}
                                onClick={() =>
                                  ask({
                                    title: 'Retire this prompt?',
                                    body: p.lastDay === null ? `"${p.text}" will not be asked. You can bring it back as a draft.` : `"${p.text}" has run. Retired, it leaves the proven bank for good.`,
                                    action: 'Retire',
                                    tone: 'bad',
                                    run: () => setStatus(p, 'retired', 'Retired.'),
                                  })
                                }
                              >
                                Retire
                              </button>
                            ) : p.lastDay === null ? (
                              <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => void setStatus(p, 'draft', 'Back to a draft.')}>
                                Bring back as a draft
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
            {admin ? (
              <Section title="New prompt">
                <NewPrompt onMade={list.reload} />
              </Section>
            ) : null}
            <Days />
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

export function DeskDailyRoom(): ReactElement {
  return (
    <DeskRoom title="Daily" lede="The prompt bank, and the answers nobody listed." icon="pencil">
      <DailyDesk />
    </DeskRoom>
  );
}
