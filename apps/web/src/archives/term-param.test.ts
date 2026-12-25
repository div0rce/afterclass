import { describe, expect, it } from 'vitest';
import { termFromParam } from './term-param';

describe('termFromParam', () => {
  it('reads a term with a space out of its address', () => {
    expect(termFromParam('Fall%202026')).toBe('Fall 2026');
  });

  it('leaves a plain term as it is', () => {
    expect(termFromParam('2026-fall')).toBe('2026-fall');
  });

  it('takes the first of a repeated segment and nothing from a missing one', () => {
    expect(termFromParam(['Spring%202027', 'x'])).toBe('Spring 2027');
    expect(termFromParam(undefined)).toBe('');
  });

  it('keeps a segment that is not a valid encoding rather than throwing', () => {
    expect(termFromParam('100%')).toBe('100%');
  });
});
