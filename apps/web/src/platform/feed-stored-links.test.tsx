// Where a stored card's key leads (docs/FEED.md §3a): a visitor reading a campus keeps that campus.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { Stored } from './feed-stored';

const hunt: feed.HuntCard = { id: 'hunt:1', kind: 'hunt', result: { settledAt: '2027-01-22T22:00:00.000Z', finders: 4, finds: 9, fullSets: 1, topCrew: null } };

describe("The Hunt's result card", () => {
  it('leads a signed-in player to The Hunt', () => {
    expect(renderToStaticMarkup(<Stored card={hunt} quadUrl={null} />)).toContain('href="/hunt"');
  });

  it("keeps the campus a visitor is reading, so the page can load that campus's hunt", () => {
    const html = renderToStaticMarkup(<Stored card={hunt} quadUrl={null} campus="rutgers" />);
    expect(html).toContain('href="/hunt?campus=rutgers"');
    expect(html).not.toContain('href="/hunt"');
  });
});

describe('the room of the week card', () => {
  const week: feed.RoomWeekCard = { id: 'roomweek:2027-01-18', kind: 'roomweek', week: '2027-01-18', owner: { handle: 'ana' }, mine: false };

  it("opens the owner's room, and the reader's own room when it is theirs", () => {
    const theirs = renderToStaticMarkup(<Stored card={week} quadUrl={null} />);
    expect(theirs).toContain('href="/room/ana"');
    expect(theirs).toContain('@ana has the room of the week');
    const own = renderToStaticMarkup(<Stored card={{ ...week, mine: true }} quadUrl={null} />);
    expect(own).toContain('href="/room"');
    expect(own).not.toContain('href="/room/ana"');
  });
});
