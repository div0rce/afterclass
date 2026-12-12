'use client';

// apps/web — the staff Money gates room (ADR-0020, docs/ECONOMY.md "Money gates"). Every surface that
// sells is closed until one admin records evidence and a second admin approves. Any admin can revoke.
// Every refusal comes from the API; every line of the record is from the staff record.
import './admin.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { DeskRoom, useAsk } from './desk';
import { Toast, useAct } from './social';
import { useApi } from './api';
import { Gate, Notice, Section } from './ui';

const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const when = (iso: string): string => WHEN.format(new Date(iso));

const STATE: Readonly<Record<platform.MoneyGateState | 'none', string>> = {
  none: 'Closed: nothing recorded',
  proposed: 'Closed: needs a second admin',
  approved: 'Open',
  revoked: 'Closed: revoked',
};

const DID: Readonly<Record<string, string>> = {
  'money_gate.propose': 'Proposed opening',
  'money_gate.approve': 'Approved opening',
  'money_gate.revoke': 'Revoked',
};

function evidenceText(e: platform.MoneyGateEvidence): string {
  if (e.kind === 'active-users') return `${e.value.toLocaleString('en-US')} active users, from ${e.source}`;
  if (e.kind === 'experiment') return `Experiment ${e.experimentId}, graded ${e.grade}`;
  return 'Live before money gates existed (pre-gate launch)';
}

function Propose({ surface, busy, onSend }: { readonly surface: platform.MoneySurface; readonly busy: boolean; readonly onSend: (body: unknown) => void }): ReactElement {
  const [kind, setKind] = useState<'active-users' | 'experiment'>('active-users');
  const [value, setValue] = useState('');
  const [source, setSource] = useState('');
  const [experimentId, setExperimentId] = useState('');
  const [grade, setGrade] = useState('');
  const [reason, setReason] = useState('');
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        const evidence = kind === 'active-users' ? { kind, value: Number(value), source } : { kind, experimentId, grade };
        onSend({ evidence, reason });
      }}
    >
      <label className="ac-field">
        <span>Evidence</span>
        <select className="ac-input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} name={`${surface}-kind`}>
          <option value="active-users">Active-user count</option>
          <option value="experiment">Experiment grade</option>
        </select>
      </label>
      {kind === 'active-users' ? (
        <>
          <label className="ac-field">
            <span>Active users</span>
            <input className="ac-input" type="number" min={1} step={1} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} required />
          </label>
          <label className="ac-field ad-span">
            <span>Where the count comes from</span>
            <input className="ac-input" value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} placeholder="Staff Growth report, weekly active, week of …" required />
          </label>
        </>
      ) : (
        <>
          <label className="ac-field">
            <span>Experiment</span>
            <input className="ac-input" value={experimentId} onChange={(e) => setExperimentId(e.target.value)} maxLength={200} required />
          </label>
          <label className="ac-field">
            <span>Grade</span>
            <input className="ac-input" value={grade} onChange={(e) => setGrade(e.target.value)} maxLength={200} required />
          </label>
        </>
      )}
      <label className="ac-field ad-span">
        <span>Why open it (kept on the staff record)</span>
        <input className="ac-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />
      </label>
      <div className="ad-span">
        <button type="submit" className="ac-btn ac-btn--small" disabled={busy}>
          Propose opening
        </button>
        <p className="ac-hint">Nothing opens yet. Another admin has to approve it.</p>
      </div>
    </form>
  );
}

function GateCard({ g, busy, act, ask }: { readonly g: platform.StaffMoneyGate; readonly busy: boolean; readonly act: ReturnType<typeof useAct>['act']; readonly ask: ReturnType<typeof useAsk>['ask'] }): ReactElement {
  const path = (action: string): string => `/api/v1/staff/money-gates/${g.surface}/${action}`;
  return (
    <li className="ac-card ad-report" data-state={g.open ? 'live' : 'ended'}>
      <p className="ad-report-head">
        <strong>{g.label}</strong>
        <span className="ac-tag">{STATE[g.state ?? 'none']}</span>
      </p>
      {g.evidence ? <p className="ac-small">{evidenceText(g.evidence)}</p> : null}
      {g.reason ? <blockquote className="ad-quote">{g.reason}</blockquote> : null}
      <p className="ac-dim ac-small">
        {g.proposedBy ? `Proposed by @${g.proposedBy}` : g.evidence?.kind === 'pre-gate launch' ? 'Recorded by the M6 migration' : ''}
        {g.approvedBy ? `, approved by @${g.approvedBy}` : ''}
        {g.approvedAt && g.state === 'approved' ? ` on ${when(g.approvedAt)}` : ''}
        {g.revokedBy && g.state === 'revoked' ? ` · revoked by @${g.revokedBy}${g.revokedAt ? ` on ${when(g.revokedAt)}` : ''}` : ''}
      </p>
      <div className="ac-actions">
        {g.state === 'proposed' ? (
          g.mine ? (
            <span className="ac-dim ac-small">You proposed this, so another admin approves it.</span>
          ) : (
            <button
              type="button"
              className="ac-btn ac-btn--small"
              disabled={busy}
              onClick={() => ask({ title: `Open ${g.label}?`, body: 'Players can pay or sell here as soon as you approve.', action: 'Approve', run: () => act(g.surface, 'POST', path('approve'), { proposedAt: g.proposedAt }, 'Approved. It is open.') })}
            >
              Approve
            </button>
          )
        ) : null}
        {g.state === 'proposed' || g.state === 'approved' ? (
          <button
            type="button"
            className="ac-btn ac-btn--small ac-btn--bad"
            disabled={busy}
            onClick={() =>
              ask({
                title: `Close ${g.label}?`,
                body: 'New sales stop at once. Webhooks, refunds, subscriptions already paid for and rewards already bought are not touched.',
                action: 'Revoke',
                tone: 'bad',
                reason: 'Why (kept on the staff record)',
                run: (why) => act(g.surface, 'POST', path('revoke'), { reason: why }, 'Revoked. It is closed.'),
              })
            }
          >
            Revoke
          </button>
        ) : null}
      </div>
      {g.state !== 'approved' && g.state !== 'proposed' ? <Propose surface={g.surface} busy={busy} onSend={(body) => void act(g.surface, 'POST', path('propose'), body, 'Proposed.')} /> : null}
    </li>
  );
}

function MoneyDesk(): ReactElement {
  const list = useApi<platform.StaffMoneyGatesResponse>('/api/v1/staff/money-gates');
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  const data = list.data;
  return (
    <>
      <Gate loading={data === undefined} error={list.error}>
        {data ? (
          <>
            <Notice>A surface sells only while it is open here. Each one also needs its own setup (Stripe keys and prices, the market switch); a gate never opens anything that setup keeps closed.</Notice>
            <Section title="Surfaces">
              <ul className="ad-stack">
                {data.gates.map((g) => (
                  <GateCard key={g.surface} g={g} busy={busy !== null} act={act} ask={ask} />
                ))}
              </ul>
            </Section>
            <Section title="Record">
              {data.record.length === 0 ? (
                <p className="ac-hint">No admin has changed a gate yet.</p>
              ) : (
                <ul className="ad-stack">
                  {data.record.map((r) => (
                    <li key={r.id} className="ac-row ad-log">
                      <span className="ac-player-text">
                        <span className="ad-log-what">
                          {DID[r.action] ?? r.action} <strong>{platform.isMoneySurface(r.surface) ? platform.MONEY_SURFACE_LABEL[r.surface] : r.surface}</strong>
                        </span>
                        {r.reason ? <span className="ad-log-why">“{r.reason}”</span> : null}
                        <span className="ac-player-sub">
                          {r.by ? `@${r.by} · ` : ''}
                          <time dateTime={r.at}>{when(r.at)}</time>
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

export function DeskMoneyRoom(): ReactElement {
  return (
    <DeskRoom title="Money gates" lede="Nothing sells until one admin records evidence and another approves. Any admin can close it." icon="lock" adminOnly>
      <MoneyDesk />
    </DeskRoom>
  );
}
