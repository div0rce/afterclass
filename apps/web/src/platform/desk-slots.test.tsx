import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { SlotBook } from './desk-slots';

const week: feed.SlotWeek = { week: '2027-02-08', closesAt: '2027-02-08T05:00:00.000Z', shares: 10, least: 500, lines: [{ sponsor: { id: 's1', name: 'Look Pizza' }, shares: 12, cents: 700, gets: 10, pays: 7_000 }] };
const draw = (book: Partial<feed.SlotBookResponse>): string =>
  renderToStaticMarkup(<SlotBook book={{ open: true, paying: 9, nextWeek: '2027-02-08', next: null, running: null, ...book }} sponsors={[]} onChange={() => undefined} />);

describe('the slot book on the desk', () => {
  it('has no form while there is room for every shop', () => {
    const html = draw({ open: false, paying: 2 });
    expect(html).toContain('Bidding opens at 8 paying shops. This campus has 2');
    expect(html).not.toContain('<form');
  });

  it('puts the week on sale first, then takes bids and says who gets what', () => {
    expect(draw({})).toContain('Sell the week of Feb 8');
    const html = draw({ next: week });
    expect(html).toContain('10 of 10 shares spoken for, from $5 each.');
    expect(html).toContain('Look Pizza');
    expect(html).toContain('$70');
    expect(html).toContain('Write the bid down');
  });

  it('keeps showing the week that is running', () => {
    expect(draw({ open: false, running: { ...week, lines: [] } })).toMatch(/Running now: the week of Feb 8.*No bids\./s);
  });
});
