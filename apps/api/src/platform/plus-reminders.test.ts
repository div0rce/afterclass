import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { reminderEmail } from './plus.js';

const DAY = 24 * 3600_000;
const FAILED = new Date('2026-12-18T15:00:00.000Z');
const at = (days: number, ms = 0): Date => new Date(FAILED.getTime() + days * DAY + ms);

describe('which failed-payment email is due', () => {
  const due = (days: number, sent: number, ms = 0) => platform.plusReminderDue(FAILED, sent, at(days, ms));

  it('is the first at the failure, the second from day 3 and the third from day 6', () => {
    expect(due(0, 0)).toBe(0);
    expect(due(2, 0, DAY - 1)).toBe(0);
    expect(due(3, 1)).toBe(1);
    expect(due(6, 2)).toBe(2);
  });

  it('is none when that step already went out, before the failure, or once the grace is over', () => {
    expect(due(0, 1)).toBeNull();
    expect(due(5, 2)).toBeNull();
    expect(due(6, 3)).toBeNull();
    expect(due(-1, 0)).toBeNull();
    expect(due(7, 0)).toBeNull();
  });

  it('skips to the latest step due, so days of downtime send one email', () => {
    expect(due(4, 0)).toBe(1);
    expect(due(6, 0, 60_000)).toBe(2);
  });

  it('has its last step inside the grace, and the grace is seven days', () => {
    expect(platform.PLUS_GRACE_MS).toBe(7 * DAY);
    expect(Math.max(...platform.PLUS_REMINDER_MS)).toBeLessThan(platform.PLUS_GRACE_MS);
    expect(platform.plusGraceEnds(FAILED)).toEqual(at(7));
  });
});

describe('the failed-payment email', () => {
  const mail = (step: number, now: Date) => reminderEmail('https://afterclass.lol', { email: 'ana@rutgers.edu', failedAt: FAILED, step }, now);

  it('counts the days left from the failure, never a typed number', () => {
    expect(mail(0, at(0)).text).toContain('for 7 more days');
    expect(mail(1, at(3)).text).toContain('for 4 more days');
    expect(mail(1, at(4, 3600_000)).text).toContain('for 3 more days');
    expect(mail(2, at(6)).text).toContain('for 1 more day ');
  });

  it('has one button to the Afterclass+ page, says how to stop, and says Afterclass, never Quad', () => {
    for (const step of [0, 1, 2]) {
      const m = mail(step, at(platform.PLUS_REMINDER_MS[step]! / DAY));
      expect(m.to).toBe('ana@rutgers.edu');
      expect(m.html).toContain('href="https://afterclass.lol/plus"');
      expect(m.text).toContain('cancel');
      expect(`${m.subject} ${m.text}`).not.toMatch(/quad/i);
      expect(`${m.subject} ${m.text}`).not.toMatch(/act now|hurry|last chance|don't miss/i);
    }
  });

  it('is a billing notice: no list headers, and it says why it was sent', () => {
    const m = mail(0, at(0));
    expect(m.headers).toBeUndefined();
    expect(m.text).toContain('its renewal payment failed');
  });
});
