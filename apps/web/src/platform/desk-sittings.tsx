'use client';

// apps/web — the staff Visits room (docs/ANALYTICS.md §13.9, ADR-0032): how long a signed-in visit
// runs, where it goes, where something was done and where it ended. Totals only, never a person.
// Every share shows what it is out of (n) and a 95% range. The API decides which campus a viewer may
// see; this page only shows what it was given.
import './admin.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { useApi } from './api';
import { Share, Table, Tiles } from './desk-growth';
import { Empty, Gate, Notice, Pills, Section } from './ui';

const DAYS = [
  { value: '1', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
] as const;

const LENGTH_LABEL: Readonly<Record<platform.SittingLength, string>> = {
  under1: 'Under a minute',
  '1to5': '1 to 5 minutes',
  '5to15': '5 to 15 minutes',
  over15: 'Over 15 minutes',
};

const count = (n: number): string => n.toLocaleString('en-US');

/** Seconds as "3 min 20 s", or "40 s" under a minute. */
export function span(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

export function SittingsDesk(): ReactElement {
  const [days, setDays] = useState<string>('7');
  const report = useApi<platform.StaffSittingsResponse>(`/api/v1/staff/sittings?days=${days}`);
  const data = report.data;
  return (
    <>
      <Notice>
        A visit is one signed-in player’s unbroken time here; half an hour of quiet ends it. Counts only, never a list of people, kept 30 days. Each share shows n and a 95% range: when two ranges
        overlap, the gap may be chance.
      </Notice>
      <Pills label="Period" options={DAYS} value={days as (typeof DAYS)[number]['value']} onChange={setDays} />
      <Gate loading={data === undefined} error={report.error}>
        {data ? (
          data.sittings === 0 ? (
            <Empty icon="clock" title="No visits yet">
              Nothing has been counted since {data.since}.
            </Empty>
          ) : (
            <>
              <Section title={`Visits since ${data.since}`}>
                <Tiles
                  tiles={[
                    ['Visits', count(data.sittings)],
                    ['Looked and did nothing', <Share key="i" rate={data.idle} />],
                    ['Time on screen, average', data.activeSeconds === null ? 'not timed yet' : span(data.activeSeconds)],
                    ...data.lengths.map((l) => [LENGTH_LABEL[l.length], <Share key={l.length} rate={l.share} />] as const),
                  ]}
                />
                <p className="ac-dim ac-small">
                  Time on screen is what the page reported while it was in front; {count(data.timed)} of {count(data.sittings)} visits reported any. Length is first signal to last.
                </p>
              </Section>
              <Section title="Where visits go">
                <Table
                  head={['Page', 'Visits that reached it', 'Did something there', 'Ended there']}
                  rows={data.surfaces.map((row) => ({
                    key: row.surface,
                    cells: [
                      <th key="s" scope="row">
                        <code>{row.surface}</code>
                      </th>,
                      <td key="r" className="ad-num">
                        {count(row.reached)}
                      </td>,
                      <td key="d">
                        <Share rate={row.did} />
                      </td>,
                      <td key="e">
                        <Share rate={row.ended} />
                      </td>,
                    ],
                  }))}
                />
                <p className="ac-dim ac-small">Ended there: the last page of the visit, out of all visits. A page many reach and few act on, where many visits end, is where players are being lost.</p>
              </Section>
            </>
          )
        ) : null}
      </Gate>
    </>
  );
}
