'use client';

// apps/web — the staff LiveOps room (docs/LIVEOPS.md): each campus's term calendar and what LiveOps
// does on each stretch of it. Read straight from @quad/config, the same data and rules the API uses,
// so this page cannot disagree with what players see.
import './admin.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { CAMPUS_CALENDARS, LIVEOPS_RULES } from '@quad/config';
import { Notice, Section } from './ui';
import { Table, Tiles } from './desk-growth';
import { hourRange } from './live';
import { FeedNotes } from './desk-notes';

const day = (date: string): string => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const RANGE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
/** "Tue, Dec 15 – Tue, Dec 22, 2026": one cell, so a phone sees the phase without scrolling sideways. */
const range = (from: string, to: string): string => RANGE.formatRange(new Date(`${from}T12:00:00Z`), new Date(`${to}T12:00:00Z`));
const hour = (h: number): string => `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
/** "9–10 PM", "11 AM–1 PM". */
const hours = (a: number, b: number): string => (hour(a).slice(-2) === hour(b).slice(-2) ? `${hour(a).slice(0, -3)}–${hour(b)}` : `${hour(a)}–${hour(b)}`);

/** What LiveOps does in a phase, in words, from the rules themselves. */
export function liveOpsDoes(phase: platform.TermPhase | null, rules: platform.LiveOpsRules = LIVEOPS_RULES): string {
  if (phase === null) return 'Nothing special: weekly live hours, pushes as usual.';
  const parts = rules.windows.filter((w) => w.phase === phase).map((w) => `${w.reason}, ${hours(w.startHour, w.endHour)} nightly`);
  parts.push(rules.quietPhases.includes(phase) ? 'no rival or promotional pushes' : 'pushes as usual');
  const text = parts.join('; ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** The whole calendar as stretches: from a phase's first day to the day before the next one. */
export function stretches(calendar: platform.CampusCalendar): ReadonlyArray<{ readonly from: string; readonly to: string; readonly phase: platform.PhaseAnswer }> {
  const first = calendar.terms[0];
  const last = calendar.terms[calendar.terms.length - 1];
  if (!first || !last) return [];
  const days = platform.daysBetween(first.startsOn, last.endsOn) + 1;
  const changes = platform.phaseChanges(calendar, first.startsOn, days);
  return changes.map((c, i) => ({ from: c.date, to: changes[i + 1] ? platform.addDays((changes[i + 1] as platform.CalendarDay).date, -1) : last.endsOn, phase: c.phase }));
}

function CampusCalendarView({ calendar }: { readonly calendar: platform.CampusCalendar }): ReactElement {
  const [now] = useState(() => Date.now());
  const today = platform.localDay(new Date(now), calendar.timeZone);
  const phase = platform.termPhase(calendar, now);
  const term = platform.academicTermAt(calendar, now);
  const studyBreak = platform.phaseWindow(calendar, LIVEOPS_RULES, now);
  return (
    <>
      <Section title={`${calendar.title} · today`}>
        <Tiles
          tiles={[
            ['Phase', phase.phase === null ? 'outside the calendar' : phase.label],
            ['This term', term ? term.title : 'none'],
            ['Rival and promo pushes', platform.pushesAllowed(calendar, LIVEOPS_RULES, now) ? 'allowed' : 'held (break)'],
            [
              'Next study break',
              studyBreak
                ? `${studyBreak.live ? 'On now' : day(platform.localDay(new Date(studyBreak.startsAt), calendar.timeZone))}, ${hourRange(Date.parse(studyBreak.startsAt), Date.parse(studyBreak.endsAt), calendar.timeZone)}`
                : 'none this week',
            ],
          ]}
        />
      </Section>
      <Section title="The calendar">
        <Table
          head={['Dates', 'Phase and what LiveOps does']}
          rows={stretches(calendar).map((s) => {
            const current = s.from <= today && today <= s.to;
            return {
              key: s.from,
              cells: [
                <th key="d" scope="row" className="ad-wrap ad-dates" {...(current ? { 'aria-current': 'date' as const } : {})}>
                  {range(s.from, s.to)}
                </th>,
                <td key="p" className="ad-wrap">
                  <span className="ad-phase" data-phase={s.phase.phase ?? 'none'}>
                    {s.phase.label}
                  </span>
                  {current ? <em className="ad-few"> now</em> : null}
                  <span className="ad-does">{liveOpsDoes(s.phase.phase)}</span>
                </td>,
              ],
            };
          })}
        />
        <p className="ac-dim ac-small">
          Dates are {calendar.timeZone} calendar days; a phase starts at local midnight. Source: {calendar.source}. Term shape from gradpath (campus {calendar.campus}).
        </p>
      </Section>
    </>
  );
}

export function LiveOpsDesk(): ReactElement {
  return (
    <>
      <Notice>
        What LiveOps does by date. During finals the live games add a nightly study-break hour and say why. During breaks no rival or promotional push goes out (sign-in mail and replies
        still do). A campus with no calendar gets none of this.
      </Notice>
      <FeedNotes />
      {Object.values(CAMPUS_CALENDARS).map((c) => (
        <CampusCalendarView key={c.campus} calendar={c} />
      ))}
    </>
  );
}
