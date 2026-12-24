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
