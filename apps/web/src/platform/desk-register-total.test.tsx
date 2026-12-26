import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { RegisterTotal, dollarsToCents } from './desk-register-total';

describe("a shop's own total, typed in", () => {
  it('reads dollars the way people write them, to the cent, and refuses what is not an amount', () => {
    expect(['512.40', '$512.4', ' 1,204.50 ', '1,234,567', '0', '19.99'].map(dollarsToCents)).toEqual([51_240, 51_240, 120_450, 123_456_700, 0, 1_999]);
    for (const bad of ['', '12.345', '-5', '1e3', '12,5', 'ten', '5 dollars', '99999999']) expect(dollarsToCents(bad), bad).toBeNull();
  });

  it('asks for the shop, the month, the orders and the dollars, and is not there with no shop', () => {
    const shop = { id: 's1', name: 'Griddle House' } as platform.StaffSponsor;
    const html = renderToStaticMarkup(<RegisterTotal sponsors={[shop]} onSaved={() => undefined} />);
    for (const part of ['Griddle House', '>Month<', '>Orders<', 'Dollars, after the discount', 'Save the month']) expect(html).toContain(part);
    expect(renderToStaticMarkup(<RegisterTotal sponsors={[]} onSaved={() => undefined} />)).toBe('');
  });
});
