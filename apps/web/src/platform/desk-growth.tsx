'use client';

// apps/web — the staff Growth room (docs/ANALYTICS.md §13): who signs up, starts playing and comes
// back, and what invites bring. Totals only, never a person. Every share shows what it is out of (n) and a 95% range, and a group
// under 30 says so. Nothing here compares two numbers and calls the difference real. The API decides
// which campus a viewer may see; this page only shows what it was given.
import './admin.css';
import { Fragment, useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { useApi } from './api';
import { Empty, Gate, Notice, Pills, Section } from './ui';

type Rate = platform.Rate;

const WEEKS = [
  { value: '4', label: '4 weeks' },
  { value: '12', label: '12 weeks' },
  { value: '26', label: '26 weeks' },
] as const;

const pct = (n: number): string => `${Math.round(n * 100)}%`;
const count = (n: number): string => n.toLocaleString('en-US');

/** A share as "42%", then "31–55%, n=24", flagged when the group is under 30. */
export function Share({ rate }: { readonly rate: Rate | null }): ReactElement {
  if (!rate || rate.rate === null || rate.low === null || rate.high === null) {
    return (
      <span className="ad-rate">
        <b>–</b>
        <small>{rate ? 'none due yet' : 'not counted'}</small>
      </span>
    );
  }
  return (
    <span className="ad-rate" title={`${rate.k} of ${rate.n}. 95% range ${pct(rate.low)} to ${pct(rate.high)}.`}>
      <b>{pct(rate.rate)}</b>
      <small>
        {pct(rate.low)}–{pct(rate.high)}, n={count(rate.n)}
        {rate.small ? <em className="ad-few"> under 30</em> : null}
      </small>
    </span>
  );
}

export function Tiles({ tiles }: { readonly tiles: ReadonlyArray<readonly [string, ReactElement | string]> }): ReactElement {
  return (
    <dl className="ad-counts">
      {tiles.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows of shares in a table that scrolls sideways on a phone rather than squeezing. */
export function Table({ head, rows }: { readonly head: readonly string[]; readonly rows: ReadonlyArray<{ readonly key: string; readonly cells: readonly ReactElement[] }> }): ReactElement {
  return (
    <div className="ad-scroll">
      <table className="ad-table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((c, i) => (
                <Fragment key={i}>{c}</Fragment>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GRADE_MEANING: Readonly<Record<platform.EvidenceGrade, string>> = {
  A: 'Grade A: counted from records the server wrote as it happened',
  B: 'Grade B: worked out from such records by a written rule',
  C: 'Grade C: an estimate',
};

/** A number with its evidence grade beside it (docs/ANALYTICS.md §13.8). */
export function Graded({ grade, children }: { readonly grade: platform.EvidenceGrade; readonly children: ReactElement | string }): ReactElement {
  return (
    <span className="ad-graded">
      {children}
      <abbr className="ad-grade" title={GRADE_MEANING[grade]}>
        {grade}
      </abbr>
    </span>
  );
}

const money = (cents: Readonly<Record<string, number>>): string => {
  const parts = Object.entries(cents).map(([currency, n]) => (n / 100).toLocaleString('en-US', { style: 'currency', currency: currency.toUpperCase() }));
  return parts.length ? parts.join(' + ') : '$0';
};

/** What each homepage-card action is called on the desk (ADR-0021). */
const NEXT_LABEL: Readonly<Record<platform.NextAction, string>> = {
  territory: 'Your territory changed',
  play_quad: 'Play Quad',
  play_game: 'Your next step in a game',
  sponsor_offer: 'Sponsor line',
  plus_offer: 'Afterclass+ offer',
  store_offer: 'Store offer',
  none: 'Nothing shown',
};

const num = (n: number): ReactElement => <td className="ad-num">{count(n)}</td>;
const cell = (rate: Rate): ReactElement => (
  <td>
    <Share rate={rate} />
  </td>
);

export function GrowthDesk(): ReactElement {
  const [weeks, setWeeks] = useState<string>('12');
  const [campus, setCampus] = useState('');
  const report = useApi<platform.StaffGrowthResponse>(`/api/v1/staff/growth?weeks=${weeks}${campus ? `&campus=${encodeURIComponent(campus)}` : ''}`);
  const data = report.data;
  return (
    <>
      <Notice>
        Counts from our own records, never a list of people. Each share shows n (how many it is out of) and a 95% range: when two ranges overlap, the gap may be chance. Under 30 is flagged as too few to
        read much into. Nothing here shows that anything caused anything.
      </Notice>
      <Pills label="Period" options={WEEKS} value={weeks as (typeof WEEKS)[number]['value']} onChange={setWeeks} />
      {data && data.campuses.length > 0 ? (
        <Pills label="Campus" options={[{ value: '', label: 'All campuses' }, ...data.campuses.map((c) => ({ value: c.id, label: c.title }))]} value={campus} onChange={setCampus} />
      ) : null}
      <Gate loading={data === undefined} error={report.error}>
        {data ? (
          data.funnel.signups === 0 && !data.funnel.visits ? (
            <Empty icon="star" title="Nothing to count yet">
              No sign-ups {data.campus ? `at ${data.campus.title} ` : ''}since {data.since}.
            </Empty>
          ) : (
            <>
              <Section title={`Funnel since ${data.since}${data.campus ? ` · ${data.campus.title}` : ''}`}>
                <Tiles
                  tiles={[
                    ['Visits', data.funnel.visits === null ? 'all campuses only' : count(data.funnel.visits)],
                    ['Signed up', count(data.funnel.signups)],
                    ['Signed up, of visits', <Share key="s" rate={data.funnel.signedUp} />],
                    ['Played once', <Share key="p" rate={data.funnel.played} />],
                    ['Back on day 1', <Share key="1" rate={data.funnel.d1} />],
                    ['Back on day 7', <Share key="7" rate={data.funnel.d7} />],
                    ['Back on day 30', <Share key="30" rate={data.funnel.d30} />],
                  ]}
                />
                <p className="ac-dim ac-small">
                  Back on day N: played on the Nth day after signing up (UTC), out of those whose day N has ended. A visit is a signed-out arrival, once per browser tab.
                </p>
              </Section>
              <Section title={`Active players · ${data.activity.day}`}>
                <Tiles
                  tiles={[
                    ['Daily (DAU)', <Graded key="d" grade={platform.EVIDENCE.dau}>{count(data.activity.dau)}</Graded>],
                    ['Weekly (WAU, 7 days)', <Graded key="w" grade={platform.EVIDENCE.wau}>{count(data.activity.wau)}</Graded>],
                    ['Monthly (MAU, 28 days)', <Graded key="m" grade={platform.EVIDENCE.mau}>{count(data.activity.mau)}</Graded>],
                    ['DAU of MAU', <Graded key="s" grade={platform.EVIDENCE.stickiness}><Share rate={data.activity.stickiness} /></Graded>],
                  ]}
                />
                <p className="ac-dim ac-small">
                  Active: played any Afterclass game at least once that campus day. A visit alone does not count. Days follow the campus clock; the last day shown is the last one that has
                  ended, and WAU and MAU end on it.
                </p>
              </Section>
              {data.releaseReturns.length > 0 ? (
                <Section title="Back the next release week">
                  <Table
                    head={['Week', 'Released', 'Played', 'Back next week']}
                    rows={data.releaseReturns.map((w) => ({
                      key: String(w.week),
                      cells: [
                        <th key="w" scope="row">
                          Week {w.week}
                        </th>,
                        <td key="r">{w.start.slice(0, 10)}</td>,
                        num(w.active),
                        <td key="b">
                          <Graded grade={platform.EVIDENCE.releaseReturn}>
                            {/* Not due yet comes as null; Share reads null as "not counted". */}
                            <Share rate={w.back ?? platform.wilson(0, 0)} />
                          </Graded>
                        </td>,
                      ],
                    }))}
                  />
                  <p className="ac-dim ac-small">A release week runs from one game&apos;s release to the next one&apos;s. The share waits until the next week has ended.</p>
                </Section>
              ) : null}
              <Section title="Recurring revenue">
                <Tiles
                  tiles={[
                    ['MRR (Afterclass+)', <Graded key="m" grade={platform.EVIDENCE.mrr}>{money(data.revenue.cents)}</Graded>],
                    ['Subscriptions counted', count(data.revenue.subscriptions)],
                    ...(data.revenue.unpriced > 0 ? [['Active with no stored price', count(data.revenue.unpriced)] as const] : []),
                  ]}
                />
                <p className="ac-dim ac-small">
                  Active Afterclass+ subscriptions at what they renew at each month. Trials, failing payments and one-off payments (sponsors, the catalogue) are not in it. Gross revenue and refunds are
                  in Stripe.
                </p>
                <p className="ac-dim ac-small">Grades: A counted from server records, B worked out from them by a written rule, C estimated.</p>
              </Section>
              <Section title="Weekly cohorts">
                <Table
                  head={['Week of', 'Signed up', 'Played', 'Day 1', 'Day 7', 'Day 30']}
                  rows={data.cohorts.map((c) => ({ key: c.week, cells: [<th key="w" scope="row">{c.week}</th>, num(c.signups), cell(c.played), cell(c.d1), cell(c.d7), cell(c.d30)] }))}
                />
              </Section>
              <Section title="Where sign-ups came from">
                <Table
                  head={['Source', 'Signed up', 'Played', 'Day 7', 'Day 30']}
                  rows={data.sources.map((s) => ({ key: s.source, cells: [<th key="s" scope="row">{s.source}</th>, num(s.signups), cell(s.played), cell(s.d7), cell(s.d30)] }))}
                />
              </Section>
              {data.nextCard.length > 0 ? (
                <Section title="What next card">
                  <Table
                    head={['Shown', 'Times', 'Followed, of closed', 'No outcome', 'Still open', 'Policy versions']}
                    rows={data.nextCard.map((r) => ({
                      key: r.action,
                      cells: [
                        <th key="a" scope="row">
                          {NEXT_LABEL[r.action]}
                        </th>,
                        num(r.delivered),
                        r.action === 'none' ? <td key="f">-</td> : cell(platform.wilson(r.acted, r.acted + r.none)),
                        num(r.none),
                        num(r.open),
                        <td key="p" className="ac-small">
                          {r.policies.map((v) => (
                            <code key={v} style={{ display: 'block' }}>
                              {v}
                            </code>
                          ))}
                        </td>,
                      ],
                    }))}
                  />
                  <p className="ac-dim ac-small">
                    Each signed-in homepage view is one decision by the baseline policy (ADR-0021), stored with the policy versions that produced it (docs/SENTINEL.md). Followed: the card&apos;s link was tapped within 24 hours. Closed: followed, or 24 hours passed without it.
                    Load-test accounts are left out. A tap does not show the card caused the play.
                  </p>
                </Section>
              ) : null}
              {data.pulse.length > 0 ? (
                <Section title="Quad Pulse holdout (P-01)">
                  <Table
                    head={['Arm', 'Players with no charge', 'Back within 24 hours', 'All players', 'All back within 24 hours']}
                    rows={data.pulse.map((r) => ({
                      key: r.arm,
                      cells: [
                        <th key="a" scope="row">
                          {r.arm === 'pulse' ? 'Saw Pulse' : 'Holdout (count only)'}
                        </th>,
                        num(r.zeroPlayers),
                        cell(platform.wilson(r.zeroReturned, r.zeroPlayers)),
                        num(r.players),
                        cell(platform.wilson(r.returned, r.players)),
                      ],
                    }))}
                  />
                  <p className="ac-dim ac-small">
                    Players whose territory card was chosen, split by a fixed hash of their account (ADR-0022). Registered metric: back within 24 hours among players with no Quad charge when the card was
                    chosen (a homepage visit or a placement 30 minutes to 24 hours later). Each player counts once; only exposures at least 24 hours old. Read once, on the registered date; ranges
                    that overlap are not separated. Load-test accounts are left out.
                  </p>
                </Section>
              ) : null}
              {data.offers.length > 0 ? (
                <Section title="Offers: bandit against rotation (O-01)">
                  <Table
                    head={['Arm', 'Players', 'Player-days closed', 'Followed, of closed', 'Day 7 due', 'Back on day 7']}
                    rows={data.offers.map((r) => ({
                      key: r.arm,
                      cells: [
                        <th key="a" scope="row">
                          {r.arm === 'bandit' ? 'Bandit' : 'Fixed rotation'}
                        </th>,
                        num(r.players),
                        num(r.closed),
                        cell(platform.wilson(r.acted, r.closed)),
                        num(r.d7Players),
                        cell(platform.wilson(r.d7Returned, r.d7Players)),
                      ],
                    }))}
                  />
                  <p className="ac-dim ac-small">
                    Players who attested 18 or older at checkout and were shown an offer, split by a fixed hash of their account (ADR-0023); everyone else gets rotation and is left out of this read. Registered
                    metric: player-days with an offer followed within 24 hours, of player-days with an offer closed (a player counts once a day, however often they reload). Guardrail: back on day 7 after the first offer shown. The bandit is kept only if it beats rotation with no drop on day 7. Read
                    once, on the registered date; ranges that overlap are not separated. Load-test accounts are left out.
                  </p>
                </Section>
              ) : null}
              <Section title="Invites">
                <Tiles
                  tiles={[
                    ['Link opens', count(data.invites.opens)],
                    ['Signed up through one', count(data.invites.signups)],
                    ['Of those, played', <Share key="p" rate={data.invites.played} />],
                    ['Invited: back on day 7', <Share key="i7" rate={data.invites.referred.d7} />],
                    ['Not invited: back on day 7', <Share key="o7" rate={data.invites.organic.d7} />],
                    ['Invited: back on day 30', <Share key="i30" rate={data.invites.referred.d30} />],
                    ['Not invited: back on day 30', <Share key="o30" rate={data.invites.organic.d30} />],
                    ['Links shared from the invite room', count(data.invites.shares.invite ?? 0)],
                    ['Links shared during sign-up', count(data.invites.shares.start ?? 0)],
                    ['Links shared after playing', count(data.invites.shares.session ?? 0)],
                    ['Semester Wrapped cards shared', count(data.invites.shares.wrapped ?? 0)],
                  ]}
                />
              </Section>
            </>
          )
        ) : null}
      </Gate>
    </>
  );
}
