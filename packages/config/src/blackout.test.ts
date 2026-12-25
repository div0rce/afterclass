import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { blackout } from '@quad/core';
import { TENANTS } from './tenants.js';
import { blackoutEnabled } from './games.js';

const withFile = (value: unknown): Record<string, string> => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'blackout-')), 'games.json');
  writeFileSync(file, JSON.stringify(value));
  return { AFTERCLASS_GAMES_FILE: file };
};

describe('Blackout is off until an operator turns it on', () => {
  it('needs enabled: true, exactly', () => {
    expect(blackoutEnabled({})).toBe(false);
    expect(blackoutEnabled(withFile({ quad: { enabled: true } }))).toBe(false);
    expect(blackoutEnabled(withFile({ blackout: { enabled: 'yes' } }))).toBe(false);
    expect(blackoutEnabled(withFile({ blackout: { enabled: true } }))).toBe(true);
  });
});

describe('a campus with a Blackout', () => {
  it('has a hall in every chalked part of campus and nowhere else, each with windows to light', () => {
    for (const t of TENANTS) {
      if (!t.launch?.blackout) continue;
      expect([...new Set(t.launch.blackout.map((h) => h.zone))].sort()).toEqual(t.launch.chalk.map((z) => z.path).sort());
      expect(new Set(t.launch.blackout.map((h) => h.art)).size).toBe(t.launch.blackout.length);
      for (const h of t.launch.blackout) expect(h.windows).toBeGreaterThan(0);
    }
  });

  it('runs its nights inside one week', () => {
    for (const t of TENANTS) if (t.launch?.blackout) expect([t.launch.day, blackout.lastDay(t.launch.day)]).toEqual(['2027-01-19', '2027-01-22']);
  });
});
