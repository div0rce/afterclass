import { describe, expect, it } from 'vitest';
import { RUTGERS_NB_2026_27 } from '@quad/config';
import { liveOpsDoes, stretches } from './desk-liveops';

describe('the staff LiveOps calendar', () => {
  it('covers every day of the calendar once, in order', () => {
    const rows = stretches(RUTGERS_NB_2026_27);
    expect(rows[0]).toMatchObject({ from: '2026-09-01', to: '2026-11-25', phase: { label: 'Fall 2026 classes' } });
    expect(rows.at(-1)).toMatchObject({ from: '2027-06-01', to: '2027-08-19', phase: { phase: 'summer' } });
    rows.slice(1).forEach((r, i) => expect(r.from > (rows[i]?.to ?? '')).toBe(true));
    expect(rows.find((r) => r.phase.label === 'Finals week' && r.from === '2026-12-15')?.to).toBe('2026-12-22');
  });

  it('says what LiveOps does, from the rules', () => {
    expect(liveOpsDoes('finals')).toBe('Finals week study break, 9–10 PM nightly; pushes as usual.');
    expect(liveOpsDoes('break')).toBe('No rival or promotional pushes.');
    expect(liveOpsDoes(null)).toBe('Nothing special: weekly live hours, pushes as usual.');
  });
});
