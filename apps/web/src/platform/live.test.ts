import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { dayWord, hourRange, liveLine } from './live';

const at = (iso: string) => Date.parse(iso);
const NY = 'America/New_York';
// Monday 2026-12-07, 9-10 pm EST.
const WINDOW = { startsAt: '2026-12-08T02:00:00.000Z', endsAt: '2026-12-08T03:00:00.000Z', live: false };
const game = (here: number | null, window: platform.LiveWindow | null = WINDOW): platform.GameLive => ({ id: 'quad', here, minPlayers: 5, window });

describe('liveLine', () => {
  it('shows the count the server sent, and only that', () => {
    expect(liveLine(game(12), at('2026-12-07T23:00:00Z'), NY)).toEqual({ text: '12 here now', short: '12 here', label: '12 signed-in players here now', lit: false });
  });

  it('shows the next window in the viewer\'s zone when there is no count', () => {
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), NY)?.text).toBe('Live tonight 9–10 PM EST');
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), 'America/Los_Angeles')?.text).toBe('Live tonight 6–7 PM PST');
    // Still Monday night in London: the window is 2-3 am Tuesday there.
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), 'Europe/London')?.text).toBe('Live tomorrow 2–3 AM GMT');
    expect(liveLine(game(null), at('2026-12-06T15:00:00Z'), NY)?.text).toBe('Live tomorrow 9–10 PM EST');
    expect(liveLine(game(null), at('2026-12-05T15:00:00Z'), NY)?.text).toBe('Live Mon 9–10 PM EST');
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), 'Asia/Kolkata')?.text).toBe('Live today 7:30–8:30 AM GMT+5:30');
  });

  it('has a short form for the game\'s LIVE light', () => {
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), NY)?.short).toBe('next 9 PM');
    expect(liveLine(game(null), at('2026-12-06T15:00:00Z'), NY)?.short).toBe('next tmrw 9 PM');
    expect(liveLine(game(null), at('2026-12-05T15:00:00Z'), NY)?.short).toBe('next Mon 9 PM');
    expect(liveLine(game(null), at('2026-12-07T23:00:00Z'), 'Asia/Kolkata')?.short).toBe('next 7:30 AM');
  });

  it('lights the card during the window, with or without a count', () => {
    const during = at('2026-12-08T02:20:00Z');
    expect(liveLine(game(null), during, NY)).toEqual({ text: 'Live hour now, till 10 PM', short: 'live hour', label: 'Live hour on now, until 10 PM', lit: true });
    expect(liveLine(game(7), during, NY)).toMatchObject({ text: '7 here now', lit: true });
  });

  it('gives a calendar window its reason, before and during it', () => {
    const finals = { ...WINDOW, reason: 'Finals week study break', reasonShort: 'study break' };
    expect(liveLine(game(null, finals), at('2026-12-07T23:00:00Z'), NY)).toEqual({
      text: 'Finals week study break, tonight 9–10 PM EST',
      short: 'next 9 PM',
      label: 'Next live hour, finals week study break: tonight 9–10 PM EST',
      lit: false,
    });
    const during = at('2026-12-08T02:20:00Z');
    expect(liveLine(game(null, finals), during, NY)).toEqual({ text: 'Finals week study break now, till 10 PM', short: 'study break', label: 'Finals week study break on now, until 10 PM', lit: true });
    expect(liveLine(game(7, finals), during, NY)?.text).toBe('7 here now · Finals week study break');
    expect(liveLine(game(7, finals), at('2026-12-07T23:00:00Z'), NY)?.text).toBe('7 here now');
  });

  it('says nothing with no count and no window, or a window already over', () => {
    expect(liveLine(game(null, null), at('2026-12-07T23:00:00Z'), NY)).toBeNull();
    expect(liveLine(game(null), at('2026-12-08T03:00:00Z'), NY)).toBeNull();
  });
});

describe('hourRange and dayWord', () => {
  it('names both periods when the hour crosses noon, and daylight time in summer', () => {
    expect(hourRange(at('2026-07-01T15:00:00Z'), at('2026-07-01T17:00:00Z'), NY)).toBe('11 AM–1 PM EDT');
  });

  it('calls a morning or afternoon start "today", an evening one "tonight"', () => {
    const now = at('2026-12-07T12:00:00Z'); // 7 am EST
    expect(dayWord(at('2026-12-07T15:00:00Z'), now, NY)).toBe('today');
    expect(dayWord(at('2026-12-07T17:00:00Z'), now, NY)).toBe('today'); // noon
    expect(dayWord(at('2026-12-07T22:00:00Z'), now, NY)).toBe('tonight'); // 5 pm
  });

  it('finds tomorrow across the spring-forward night', () => {
    // Saturday 2026-03-07, 11 pm EST; Sunday's 9 pm EDT is tomorrow.
    expect(dayWord(at('2026-03-09T01:00:00Z'), at('2026-03-08T04:00:00Z'), NY)).toBe('tomorrow');
  });
});
