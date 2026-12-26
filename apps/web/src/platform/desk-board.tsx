'use client';

// apps/web — the staff Money board (docs/PAYMENTS.md §17, ADR-0040): every fact the money machine has, each
// labelled with what kind of number it is, and a box that answers a question by citing them. The API
// writes every sentence and decides which campus a viewer sees; this page only draws what it was given.
import './admin.css';
import './desk-board.css';
import { useState, type FormEvent, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { Gate, Notice, Pills, Section } from './ui';

const DAYS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const;
type Days = (typeof DAYS)[number]['value'];

const TITLE: Readonly<Record<platform.BoardSection, string>> = {
  money: 'Money in',
  why: 'Why it moved',
  features: 'By feature',
  offers: 'By offer',
  leaks: 'Nearly came in',
  brain: 'What the brain picked today',
  tests: 'Tests',
  gaps: 'Not measured',
};
const STATE: Readonly<Record<platform.FactState, string>> = { live: 'Live', test: 'Test mode', guess: 'Guess', unmeasured: 'Not measured' };

export function Fact({ fact }: { readonly fact: platform.BoardFact }): ReactElement {
  return (
    <li className="bd-fact" data-state={fact.state}>
      <span className="bd-top">
        <strong>{fact.label}</strong>
        <span className="bd-state">{STATE[fact.state]}</span>
      </span>
      {fact.value !== null ? <span className="bd-value">{fact.value}</span> : null}
      <span className="bd-says">{fact.says}</span>
    </li>
  );
}

const Facts = ({ facts }: { readonly facts: readonly platform.BoardFact[] }): ReactElement => (
  <ul className="bd-facts">
    {facts.map((f) => (
      <Fact key={f.id} fact={f} />
    ))}
  </ul>
);

/** What it said, with every fact it rests on underneath, or that it had nothing it could stand behind. */
export function Answer({ answer }: { readonly answer: platform.StaffAskResponse }): ReactElement {
  if (answer.answer === 'unsure') return <Notice>Nothing on this board answers that.</Notice>;
  const label = new Map(answer.facts.map((f) => [f.id, f.label]));
  return (
    <div className="bd-answer" role="status">
      <ul>
        {answer.lines.map((l) => (
          <li key={l.text}>
            {l.text} <small className="ac-dim">({l.cites.map((id) => label.get(id) ?? id).join(', ')})</small>
          </li>
        ))}
      </ul>
      <Facts facts={answer.facts} />
    </div>
  );
}

function Ask({ days }: { readonly days: Days }): ReactElement {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState<platform.StaffAskResponse | null>(null);
  const send = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setAnswer(null);
    const res = await api<platform.StaffAskResponse>('POST', `/api/v1/staff/board/ask?days=${days}`, { question });
    setBusy(false);
    setError(res.ok ? '' : res.message);
    setAnswer(res.data);
  };
  return (
    <>
      <form className="ac-form bd-ask" onSubmit={(e) => void send(e)}>
        <label className="ac-field">
          <span>Ask the machine why</span>
          <input className="ac-input" name="question" value={question} maxLength={platform.ASK_MAX_CHARS} required placeholder="Why did the store drop?" onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <button type="submit" className="ac-btn" disabled={busy}>
          {busy ? 'Reading…' : 'Ask'}
        </button>
      </form>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {answer ? <Answer answer={answer} /> : null}
    </>
  );
}

export function BoardDesk(): ReactElement {
  const [days, setDays] = useState<Days>('30');
  const board = useApi<platform.StaffBoardResponse>(`/api/v1/staff/board?days=${days}`);
  const data = board.data;
  return (
    <>
      <Pills label="Period" options={DAYS} value={days} onChange={setDays} />
      <Gate loading={data === undefined} error={board.error}>
        {data ? (
          <>
            {data.ask ? <Ask days={days} /> : null}
            {platform.BOARD_SECTIONS.map((section) => {
              const facts = data.facts.filter((f) => f.section === section);
              return facts.length > 0 ? (
                <Section key={section} title={TITLE[section]}>
                  <Facts facts={facts} />
                </Section>
              ) : null;
            })}
          </>
        ) : null}
      </Gate>
    </>
  );
}
