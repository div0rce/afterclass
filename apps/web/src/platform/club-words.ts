// apps/web — the words of what's on and the hall race (docs/CLUBS.md). Pure. Every day and time is the
// campus's, whatever clock the phone is on.
import { platform, type clubs } from '@quad/core';

const day = (iso: string, opts: Intl.DateTimeFormatOptions): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

/** "Today", "Tomorrow", "Fri, Feb 12". One that began before midnight and is still on is today's. */
export const dayName = (iso: string, today: string): string => (iso <= today ? 'Today' : iso === platform.addDays(today, 1) ? 'Tomorrow' : day(iso, { weekday: 'short', month: 'short', day: 'numeric' }));
/** "7 PM", "7:30 PM". */
export const timeOf = (at: string, zone: string): string => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone }).replace(':00', '');
export const goingLine = (going: number): string => (going === 0 ? 'Nobody yet' : `${going.toLocaleString('en-US')} going`);

const shortDay = (iso: string): string => day(iso, { month: 'short', day: 'numeric' });
/** The one line over the race. */
export function raceLine(race: Pick<clubs.HallRace, 'state' | 'firstDay' | 'lastDay' | 'halls'>, today: string): string {
  if (race.state === 'soon') return `Most tickets won from ${shortDay(race.firstDay)} to ${shortDay(race.lastDay)} takes it.`;
  const first = race.halls.filter((h) => h.rank === 1);
  if (race.state === 'over') return first.length === 1 ? `${first[0]!.name} won.` : first.length > 1 ? 'A tie at the top.' : 'No hall had ten people counting.';
  return today === race.lastDay ? 'Last day.' : `Ends ${shortDay(race.lastDay)}.`;
}
/** What the reader alone is told about themselves. */
export function myRaceLine(mine: NonNullable<clubs.HallRace['mine']>): string {
  if (!mine.hall) return 'Pick your hall to race.';
  if (!mine.counting) return `Not counting. Turn it on to add your tickets to ${mine.hall.name}.`;
  const tickets = `${mine.tickets.toLocaleString('en-US')} ${mine.tickets === 1 ? 'ticket' : 'tickets'}`;
  return mine.place === null ? `${tickets} for ${mine.hall.name}. It shows once 10 people there count.` : `${tickets}. You’re #${mine.place} in ${mine.hall.name}. Only you see that.`;
}
