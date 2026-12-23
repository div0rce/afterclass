'use client';

// apps/web — the staff Hit bar room (docs/HIT_BAR.md): the eleven numbers the launch is judged on.
// Each one is drawn as a bar with two notches, the worry level and the hit level, so where a number
// sits is read before its digits are. Totals only, never a person. The API decides which campus a
// viewer may see and what every number is; this page draws what it was given.
import './admin.css';
import './desk-bar.css';
import { useState, type CSSProperties, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { DeskRoom } from './desk';
import { Table } from './desk-growth';
import { Empty, Gate, Pills, Section } from './ui';

type Measure = platform.BarMeasure;

const STATUS: Readonly<Record<platform.BarStatus, string>> = { hit: 'Hit', worry: 'Worry', watch: 'Keep watching', wait: 'Not yet' };

const count = (n: number): string => n.toLocaleString('en-US');
const day = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** A level or a value in the measure's own unit: a share as a percent, a rate to one decimal, a count whole. */
export function barNumber(unit: platform.BarUnit, n: number): string {
  if (unit === 'share') return `${Math.round(n * 100)}%`;
  if (unit === 'per') return n.toFixed(n < 10 ? 1 : 0);
  return count(Math.round(n));
}

/**
 * Where the value and the two notches sit on the track, as shares of its width. The track runs from
 * zero to twice the hit level (a share never past 100%), so the hit notch is at the same place on
 * every bar and a value far past it simply fills the track.
 */
export function barScale(m: Pick<Measure, 'unit' | 'hit' | 'worry' | 'value'>): { readonly hit: number; readonly worry: number | null; readonly value: number | null } {
  const top = m.unit === 'share' ? Math.min(1, m.hit * 2) : m.hit * 2;
  const at = (n: number): number => (top > 0 ? Math.max(0, Math.min(1, n / top)) : 0);
  return { hit: at(m.hit), worry: m.worry === null ? null : at(m.worry), value: m.value === null ? null : at(m.value) };
}

function Bar({ m }: { readonly m: Measure }): ReactElement {
  const scale = barScale(m);
  const style = { '--hb-hit': scale.hit, '--hb-worry': scale.worry ?? 0, '--hb-value': scale.value ?? 0 } as CSSProperties;
  const range = m.rate && m.rate.low !== null && m.rate.high !== null ? `${m.rate.k} of ${count(m.rate.n)}, ${barNumber('share', m.rate.low)} to ${barNumber('share', m.rate.high)}` : null;
  return (
    <li className="hb-row" data-status={m.status} style={style}>
      <div className="hb-head">
        <h3>{m.name}</h3>
        <span className="hb-status">{STATUS[m.status]}</span>
      </div>
      <p className="hb-value">{m.value === null ? '–' : barNumber(m.unit, m.value)}</p>
      <div className="hb-track" role="img" aria-label={`${m.name}: ${m.value === null ? 'nothing to read yet' : barNumber(m.unit, m.value)}. Hit at ${barNumber(m.unit, m.hit)}${m.worry === null ? '' : `, worry under ${barNumber(m.unit, m.worry)}`}.`}>
        {scale.value === null ? null : <span className="hb-fill" />}
        {scale.worry === null ? null : <span className="hb-notch hb-notch--worry" />}
        <span className="hb-notch hb-notch--hit" />
      </div>
      <div className="hb-levels" aria-hidden="true">
        {scale.worry === null || m.worry === null ? null : <span className="hb-level hb-level--worry">{barNumber(m.unit, m.worry)}</span>}
        <span className="hb-level hb-level--hit">{barNumber(m.unit, m.hit)}</span>
      </div>
      <p className="hb-note">
        {m.counted}. {range ? `${range}. ` : ''}
        {m.note}.{m.rate?.small ? ' Under 30: too few to judge.' : ''}
      </p>
    </li>
  );
}

function Report({ data }: { readonly data: platform.StaffBarResponse }): ReactElement {
  if (!data.launch) {
    return (
      <Empty icon="flag" title="No launch set">
        {data.campus ? `${data.campus.title} has no launch dates yet, so there is nothing to judge.` : 'Pick a campus.'}
      </Empty>
    );
  }
  return (
    <>
      <ol className="hb-list">
        {data.measures.map((m) => (
          <Bar key={m.id} m={m} />
        ))}
      </ol>
      <Section title="Chalk addresses">
        <Table
          head={['Address', 'Zone', 'Visits', 'Signed up', 'Played']}
          rows={data.zones.map((z) => ({
            key: z.path,
            cells: [<th key="a" scope="row">/{z.path}</th>, <td key="n">{z.name}</td>, <td key="v">{count(z.visits)}</td>, <td key="s">{count(z.signups)}</td>, <td key="p">{count(z.played)}</td>],
          }))}
        />
      </Section>
      <Section title={data.season ? `Drop spots, ${day(data.season.from)} to ${day(data.season.to)}` : 'Drop spots'}>
        {data.shops.length === 0 ? (
          <Empty icon="flag" title="No drop is open this season" />
        ) : (
          <Table
            head={['Spot', 'Claims']}
            rows={data.shops.map((s) => ({ key: s.name, cells: [<th key="n" scope="row">{s.name}</th>, <td key="c">{count(s.claims)}</td>] }))}
          />
        )}
      </Section>
      <Section title={`Counted since ${day(data.launch.day)}`}>
        <dl className="ad-counts">
          {data.counts.map((c) => (
            <div key={c.label}>
              <dt>{c.label}</dt>
              <dd>{count(c.n)}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}

export function DeskBarRoom(): ReactElement {
  const [campus, setCampus] = useState('');
  const report = useApi<platform.StaffBarResponse>(`/api/v1/staff/bar${campus ? `?campus=${encodeURIComponent(campus)}` : ''}`);
  const { data } = report;
  return (
    <DeskRoom title="Hit bar" lede={data?.launch ? `Launch ${day(data.launch.day)}. Read ${day(data.launch.readDay)}.` : 'What counts as a hit.'} icon="trophy" adminOnly>
      {data && data.campuses.length > 0 ? (
        <Pills label="Campus" options={data.campuses.map((c) => ({ value: c.id, label: c.title }))} value={campus || (data.campus?.id ?? '')} onChange={setCampus} />
      ) : null}
      <Gate loading={data === undefined} error={report.error}>
        {data ? <Report data={data} /> : null}
      </Gate>
    </DeskRoom>
  );
}
