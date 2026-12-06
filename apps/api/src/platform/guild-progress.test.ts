import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { lastClosedWeek } from './guilds.js';

const { guildChallengeTarget, guildColorLevel, guildLevel, guildLevelXp, guildStreak } = platform;

describe('guild levels', () => {
  it('follow 500 × n(n−1)/2, level 1 at nothing', () => {
    expect([1, 2, 3, 4, 5].map(guildLevelXp)).toEqual([0, 500, 1500, 3000, 5000]);
    expect(guildLevel(0)).toBe(1);
    expect(guildLevel(499)).toBe(1);
    expect(guildLevel(500)).toBe(2);
    expect(guildLevel(1499)).toBe(2);
    expect(guildLevel(5000)).toBe(5);
  });

  it('unlock colors only above the stock set', () => {
    expect(guildColorLevel('#0fa697')).toBe(1);
    expect(guildColorLevel('#b0703c')).toBe(3);
    expect(guildColorLevel('#5b2a86')).toBe(5);
  });
});

describe('the weekly challenge', () => {
  it('asks for the configured members, never more than the guild has or than can count', () => {
    expect(guildChallengeTarget(3, 12, 10)).toBe(3);
    expect(guildChallengeTarget(3, 2, 10)).toBe(2);
    expect(guildChallengeTarget(5, 12, 4)).toBe(4);
    expect(guildChallengeTarget(3, 0, 10)).toBe(1);
  });
});

describe('streaks', () => {
  const last = new Date('2026-11-30T00:00:00.000Z');
  const week = (weekStart: string, challengeMet: boolean) => ({ weekStart: `${weekStart}T00:00:00.000Z`, challengeMet });

  it('count met weeks in a row back from the last closed week', () => {
    expect(guildStreak([week('2026-11-30', true), week('2026-11-23', true), week('2026-11-16', false), week('2026-11-09', true)], last)).toBe(2);
  });

  it('break on a missing week and on a missed last week', () => {
    expect(guildStreak([week('2026-11-30', true), week('2026-11-16', true)], last)).toBe(1);
    expect(guildStreak([week('2026-11-23', true)], last)).toBe(0);
    expect(guildStreak([], last)).toBe(0);
  });
});

describe('the last closed week', () => {
  it('is the week before the current one, once the grace after midnight has passed', () => {
    expect(lastClosedWeek(new Date('2026-12-09T12:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    // Monday 00:05: last week is still in its grace, so the one before is the last closed.
    expect(lastClosedWeek(new Date('2026-12-07T00:05:00Z')).toISOString()).toBe('2026-11-23T00:00:00.000Z');
    expect(lastClosedWeek(new Date('2026-12-07T00:11:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });
});
