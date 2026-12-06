import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { shortStanding, standing } from './schools';

const school = (over: Partial<platform.SchoolView>): platform.SchoolView => ({
  slug: 'example',
  name: 'Example University',
  status: 'requested',
  count: 0,
  threshold: 100,
  domains: ['example.edu'],
  recognized: true,
  ...over,
});

describe('where a school stands', () => {
  const cases: ReadonlyArray<readonly [Partial<platform.SchoolView>, string, string]> = [
    [{ status: 'unrequested' }, 'Nobody from Example University has asked yet. Be the first.', 'Be the first'],
    [{ count: 1 }, '1 student asked so far. We review Example University at 100.', '1 student in'],
    [{ count: 1234, threshold: 5000 }, '1,234 students asked so far. We review Example University at 5,000.', '1,234 students in'],
    [{ count: 100 }, 'Enough students asked. We are reviewing Example University.', '100 students in'],
    [{ status: 'approved', count: 140 }, 'Example University is approved. No opening date is set.', '140 students in'],
    [{ status: 'live', count: 140 }, 'Example University is on Afterclass.', 'Live'],
  ];

  it.each(cases)('%o', (over, long, short) => {
    expect(standing(school(over))).toBe(long);
    expect(shortStanding(school(over))).toBe(short);
  });

  it('tells someone who just asked that confirming is what counts', () => {
    expect(standing(school({ count: 0 }), true)).toBe('You asked. Confirm your address to be counted.');
    expect(standing(school({ status: 'live' }), true)).toBe('Example University is on Afterclass.');
  });

  it('never names a date or promises an opening', () => {
    for (const [over] of cases) expect(standing(school(over))).not.toMatch(/\d{4}|soon|coming|will open|launch/i);
  });
});
