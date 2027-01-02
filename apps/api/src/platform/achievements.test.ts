import { describe, expect, it } from 'vitest';
import { duel } from '@quad/core';
import type { PlayerStats } from '@quad/db';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUPS, achievementSummary, playCouldUnlock, progressOf } from './achievements.js';

const NOTHING: PlayerStats = {
  placements: 0, surviving: 0, quadDays: 0, quadStreak: 0, pioneer: false, friends: 0, inGuild: false, guildOwner: false, guildSize: 0,
  referrals: 0, gameInvites: 0, itemsOwned: 0, purchases: 0, itemsPublished: 0, eventsEntered: 0, eventWins: 0, onboarded: false,
  tutorials: 0, gamesPlayed: 0, lifetimeTickets: 0, squirrelsPeak: 0,
};

describe('achievement definitions', () => {
  it('name the Squirrels lobbies at the ratings the lobbies start at', () => {
    for (const id of ['junior', 'senior', 'super']) expect(ACHIEVEMENTS.find((a) => a.id === `squirrels.${id}`)?.need).toBe(duel.TIERS.find((t) => t.id === id)?.from);
  });

  it('have unique ids and valid numbers', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    const groups = new Set<string>(ACHIEVEMENT_GROUPS.map((g) => g.id));
    for (const a of ACHIEVEMENTS) {
      expect(a.id, a.id).toMatch(/^[a-z]+\.[a-z0-9-]+$/);
      expect(groups.has(a.group), a.id).toBe(true);
      expect(a.name.length, a.id).toBeGreaterThan(0);
      expect(a.description.length, a.id).toBeGreaterThan(0);
      expect(Number.isInteger(a.need) && a.need >= 1, a.id).toBe(true);
      expect(Number.isInteger(a.tickets) && a.tickets >= 25 && a.tickets <= 500, a.id).toBe(true);
      expect(Number.isInteger(a.points) && a.points >= 5 && a.points <= 100, a.id).toBe(true);
      expect(a.stat in NOTHING, a.id).toBe(true);
      // A yes/no stat can only ever reach 1.
      if (typeof NOTHING[a.stat] === 'boolean') expect(a.need, a.id).toBe(1);
    }
  });

  it('are all locked for a player who has done nothing', () => {
    for (const a of ACHIEVEMENTS) expect(progressOf(a, NOTHING)).toEqual({ have: 0, need: a.need });
  });

  it('report progress up to, and never past, what is needed', () => {
    const hundred = ACHIEVEMENTS.find((a) => a.id === 'quad.hundred');
    const pioneer = ACHIEVEMENTS.find((a) => a.id === 'quad.pioneer');
    if (!hundred || !pioneer) throw new Error('missing definitions');
    expect(progressOf(hundred, { ...NOTHING, placements: 37 })).toEqual({ have: 37, need: 100 });
    expect(progressOf(hundred, { ...NOTHING, placements: 250 })).toEqual({ have: 100, need: 100 });
    expect(progressOf(pioneer, { ...NOTHING, pioneer: true })).toEqual({ have: 1, need: 1 });
  });
});

describe('achievementSummary', () => {
  it('counts what is held, adds its points and lists the newest six', () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, n));
    const held = new Map(ACHIEVEMENTS.slice(0, 8).map((a, i) => [a.id, at(i + 1)]));
    held.set('retired.achievement', at(20)); // no longer defined: counts for nothing
    const summary = achievementSummary(held);
    expect(summary.unlocked).toBe(8);
    expect(summary.total).toBe(ACHIEVEMENTS.length);
    expect(summary.points).toBe(ACHIEVEMENTS.slice(0, 8).reduce((sum, a) => sum + a.points, 0));
    expect(summary.recent.map((r) => r.id)).toEqual(ACHIEVEMENTS.slice(2, 8).map((a) => a.id).reverse());
  });
});

describe('playCouldUnlock', () => {
  const after = (total: number, today = total) => playCouldUnlock(1, { today, total });

  it('checks on the first play of the day', () => {
    expect(after(43, 1)).toBe(true);
    expect(after(43, 2)).toBe(false);
  });

  it('checks when the lifetime score reaches a number an achievement asks for', () => {
    for (const total of [1, 2, 3, 5, 7, 10, 25, 100, 1000]) expect(after(total, 50), String(total)).toBe(true);
  });

  it('checks every tenth point and skips the plays in between', () => {
    expect(after(60, 50)).toBe(true);
    for (const total of [41, 44, 46, 49, 101, 999]) expect(after(total, 50), String(total)).toBe(false);
  });

  it('does not miss a number crossed by a play worth several points', () => {
    expect(playCouldUnlock(5, { today: 40, total: 102 })).toBe(true); // 97 -> 102 crosses 100
    expect(playCouldUnlock(5, { today: 40, total: 48 })).toBe(false); // 43 -> 48 crosses nothing
  });
});
