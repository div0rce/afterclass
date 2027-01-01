// What's on, the hall race and a club's corner (docs/CLUBS.md): every state of each, and times on the
// campus's clock whatever clock the reader's is.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { clubs as rules } from '@quad/core';
import { PICTURE } from './club-art';
import { dayName, goingLine, myRaceLine, raceLine, timeOf } from './club-words';
import { ClubCorner, Race, YourCrew } from './clubs';
import { Stored } from './feed-stored';

const NY = 'America/New_York';
const act = async (): Promise<boolean> => true;
const nothing = (): void => undefined;
const event = (over: Partial<rules.ClubEvent> = {}): rules.ClubEvent => ({
  id: 'e1', title: 'Dumpling night', place: 'The courtyard', at: '2027-01-02T00:30:00.000Z', picture: 'food', club: { slug: 'look', name: 'Look Crew', emblem: null, kind: 'club' } as unknown as rules.ClubEvent['club'], going: 0, mine: false, yours: false, ...over,
});
const corner = (club: Partial<rules.ClubStanding>): string =>
  renderToStaticMarkup(<ClubCorner slug="look" club={{ kind: 'club', officer: false, door: null, events: [], left: 5, today: '2027-01-01', zone: NY, ...club } as rules.ClubStanding} act={act as never} busy={null} ask={nothing} report={nothing} reload={nothing} />);
const halls = [
  { id: 'a', name: 'Oak Hall', total: 1200, players: 14, rank: 1 },
  { id: 'b', name: 'Elm Hall', total: 600, players: 10, rank: 2 },
];
const race = (over: Partial<rules.HallRace> = {}): string =>
  renderToStaticMarkup(<Race race={{ state: 'on', firstDay: '2027-01-19', lastDay: '2027-01-25', halls, mine: null, ...over }} today="2027-01-20" act={act as never} busy={null} />);

describe('the words', () => {
  it('names the day, and one that began before midnight is still today’s', () => {
    expect([dayName('2027-01-01', '2027-01-01'), dayName('2026-12-31', '2027-01-01'), dayName('2027-01-02', '2027-01-01'), dayName('2027-01-05', '2027-01-01')]).toEqual(['Today', 'Today', 'Tomorrow', 'Tue, Jan 5']);
  });
  it('reads a time on the campus clock', () => {
    expect([timeOf('2027-01-02T00:30:00Z', NY), timeOf('2027-01-02T00:00:00Z', NY), timeOf('2027-01-02T00:00:00Z', 'America/Los_Angeles')]).toEqual(['7:30 PM', '7 PM', '4 PM']);
  });
  it('counts who is going and never lists them', () => {
    expect([goingLine(0), goingLine(1), goingLine(1240)]).toEqual(['Nobody yet', '1 going', '1,240 going']);
  });
  it('says where the race is, with real dates and no hurry', () => {
    const at = { firstDay: '2027-01-19', lastDay: '2027-01-25', halls };
    expect(raceLine({ ...at, state: 'soon' }, '2027-01-15')).toBe('Most tickets won from Jan 19 to Jan 25 takes it.');
    expect(raceLine({ ...at, state: 'on' }, '2027-01-20')).toBe('Ends Jan 25.');
    expect(raceLine({ ...at, state: 'on' }, '2027-01-25')).toBe('Last day.');
    expect(raceLine({ ...at, state: 'over' }, '2027-01-26')).toBe('Oak Hall won.');
    expect(raceLine({ ...at, halls: halls.map((h) => ({ ...h, rank: 1 })), state: 'over' }, '2027-01-26')).toBe('A tie at the top.');
    expect(raceLine({ ...at, halls: [], state: 'over' }, '2027-01-26')).toBe('No hall had ten people counting.');
  });
  it('tells a racer their own place, and that nobody else is told', () => {
    const hall = { id: 'a', name: 'Oak Hall' };
    expect(myRaceLine({ hall: null, counting: false, tickets: 0, place: null })).toBe('Pick your hall to race.');
    expect(myRaceLine({ hall, counting: false, tickets: 0, place: null })).toContain('Not counting.');
    expect(myRaceLine({ hall, counting: true, tickets: 40, place: null })).toBe('40 tickets for Oak Hall. It shows once 10 people there count.');
    expect(myRaceLine({ hall, counting: true, tickets: 1, place: 3 })).toBe('1 ticket. You’re #3 in Oak Hall. Only you see that.');
  });
});

it('has a drawing of ours for every picture an event can carry', () => {
  expect(Object.keys(PICTURE).sort()).toEqual([...rules.PICTURES].sort());
});

describe('a crew’s own page', () => {
  it('offers the check to its officers and nobody else', () => {
    expect(corner({ kind: 'crew', officer: false })).toBe('');
    const html = corner({ kind: 'crew', officer: true });
    expect(html).toContain('We’re a club');
    expect(html).toContain('We’re a house');
  });
  it('says staff are checking once it asked', () => {
    expect(corner({ kind: 'crew', officer: true, asked: 'house' })).toContain('Staff are checking you’re a real house.');
  });
  it('lets officers post while the week has room, and a house work its door', () => {
    expect(corner({ officer: true })).toContain('Post an event');
    expect(corner({ officer: true, left: 0 })).not.toContain('Post an event');
    expect(corner({})).not.toContain('Post an event');
    expect(corner({ kind: 'house', officer: true, door: false })).toContain('Open the door');
    expect(corner({ kind: 'house', officer: true, door: true })).toContain('aria-checked="true"');
    expect(corner({ kind: 'house', officer: false, door: true })).not.toContain('Shut the door');
  });
  it('reports another club’s event and takes down its own', () => {
    expect(corner({ events: [event()] })).toContain('Report event');
    expect(corner({ events: [event({ yours: true })] })).toContain('Take it down');
    expect(corner({ events: [event()] })).toContain('Today, 7:30 PM, The courtyard');
  });
});

it('gives an officer the same two on What’s on, where the iPhone app’s own crew page can’t', () => {
  const yours = (crew: Parameters<typeof YourCrew>[0]['crew']): string => renderToStaticMarkup(<YourCrew crew={crew} act={act as never} busy={null} />);
  expect(yours({ slug: 'look', name: 'Look Crew', kind: 'crew', door: null })).toContain('We’re a house');
  expect(yours({ slug: 'look', name: 'Look Crew', kind: 'crew', door: null, asked: 'club' })).toContain('Staff are checking');
  expect(yours({ slug: 'look', name: 'Look Crew', kind: 'house', door: false })).toContain('Open the door');
  expect(yours({ slug: 'look', name: 'Look Crew', kind: 'club', door: null })).toBe('');
});

describe('the race', () => {
  it('shows each hall’s name, total and how many, and no player', () => {
    const html = race();
    expect(html).toContain('Oak Hall');
    expect(html).toContain('1,200');
    expect(html).toContain('14 playing');
    expect(html).not.toMatch(/href="\/u\/|@/);
  });
  it('is off until the reader turns it on, and a reader with no hall is sent to pick one', () => {
    expect(race({ mine: { hall: { id: 'a', name: 'Oak Hall' }, counting: false, tickets: 0, place: null } })).toContain('aria-checked="false"');
    expect(race({ mine: { hall: null, counting: false, tickets: 0, place: null } })).toContain('href="/room"');
  });
  it('with nobody up yet says what puts a hall up', () => {
    expect(race({ halls: [] })).toContain('A hall goes up once 10 people there count.');
    expect(rules.HALL_MIN).toBe(10);
  });
});

it("draws a club's card on the campus's clock, so the page on the calendar is the day the line says", () => {
  // 11:59 PM on January 21 on campus is already the 22nd in UTC and the 22nd in Tokyo.
  for (const zone of [NY, 'Asia/Tokyo']) {
    const card = { id: 'club:1', kind: 'club', title: 'Dumpling night', place: 'The courtyard', startsAt: '2027-01-22T04:59:00.000Z', club: 'Look Crew', day: 'today', zone } as const;
    const html = renderToStaticMarkup(<Stored card={card} quadUrl={null} />);
    expect(html).toContain(zone === NY ? 'today at 11:59 PM' : 'today at 1:59 PM');
    expect(html).toContain(zone === NY ? '>21<' : '>22<');
  }
});
