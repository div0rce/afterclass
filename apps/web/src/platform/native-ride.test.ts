// The iPhone app draws the bus ride to a player's room itself (docs/IOS.md §1d). It gets the letters of the
// sign, the drawing's camera and the campuses' routes from here, and a list of the site's own answers that
// CI holds the Swift to (apps/ios/Checks/main.swift). After changing the ride, `npx vitest run
// src/platform/native-ride.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listTenants } from '@quad/config';
import { tenant } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { LETTERS, NOWHERE, RIDE_SIZE, SIGN, farRoad, rideSky, signPath, type RideSide } from './ride-scene';
import { RIDE_IN_MS, RIDE_OUT_MS } from './motion';

const file = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const swift = (name: string): string => readFileSync(file(`../../../ios/Afterclass/${name}.swift`), 'utf8');
const SIDES: readonly RideSide[] = ['left', 'right'];
const buses = listTenants().filter((t) => t.transit);
const json = (value: object): string => `${JSON.stringify(value, null, 1)}\n`;

describe('the bus ride in the iPhone app', () => {
  it('has the site\'s sign, camera and routes', async () => {
    const letters = Object.fromEntries(Object.entries(LETTERS).map(([letter, rows]) => [letter, rows.split(' ')]));
    const campuses = Object.fromEntries(buses.map((t) => [t.slug, { timeZone: t.timeZone, place: t.place ?? NOWHERE, ...t.transit }]));
    expect(Object.keys(campuses).length).toBeGreaterThan(0);
    await expect(json({ ...RIDE_SIZE.phone, camera: SIGN, letters, campuses })).toMatchFileSnapshot('../../../ios/Afterclass/Ride.json');
  });

  it('is held to the site\'s own answers', async () => {
    const moments = buses.flatMap((t) => {
      const zones = [null, ...(t.transit?.homes ?? []).map((h) => h.zone)];
      // Every 53 hours and a bit for a year: each season, weekday and hour comes round.
      return Array.from({ length: 165 }, (_, i) => {
        const at = new Date(Date.UTC(2027, 0, 1) + i * 191_100_000);
        const zone = zones[i % zones.length] ?? null;
        return { at: at.getTime() / 1000, campus: t.slug, zone, sky: rideSky(at, t), sign: tenant.busSign(t.transit!, zone, at, t.timeZone) };
      });
    });
    expect(new Set(moments.map((m) => m.sky)).size).toBe(3);
    const shown = [...new Set([...moments.map((m) => m.sign), 'REXB', 'QUAD07'])];
    const signs = shown.flatMap((sign) =>
      SIDES.map((side) => ({ sign, side, runs: signPath(sign, 'phone', side).split('Z').filter(Boolean).map((run) => [...run.matchAll(/-?[\d.]+/g)].map((n) => Number(n[0]))) })),
    );
    const [x, y] = farRoad('phone');
    const far = SIDES.map((side) => ({ side, x: side === 'left' ? RIDE_SIZE.phone.w - x : x, y }));
    const giveUp = Number(/RIDE_GIVE_UP_MS = (\d+)/.exec(readFileSync(file('./motion.tsx'), 'utf8'))?.[1]) / 1000;
    const text = JSON.stringify({ moments, signs, far, pullUp: RIDE_IN_MS / 1000, driveOff: RIDE_OUT_MS / 1000, giveUp }).replaceAll('},{', '},\n{');
    await expect(`${text}\n`).toMatchFileSnapshot('../../../ios/Checks/ride.json');
  });

  it('carries the very drawings the site has', () => {
    for (const sky of ['day', 'dusk', 'night']) {
      for (const part of ['', '-left', '-right']) {
        const ours = readFileSync(file(`./ride/${sky}-phone${part}.png`));
        // `node scripts/ride-art.mjs` writes both.
        expect(readFileSync(file(`../../../ios/Afterclass/Ride/ride-${sky}-phone${part}.png`)).equals(ours), `${sky}${part}`).toBe(true);
      }
    }
  });

  it('leaves once the tab is there, and is not shown to a player who asked for less motion', () => {
    expect(swift('Motion')).toContain('isReduceMotionEnabled');
    expect(swift('Router')).toContain('motion.go(from: tab, to: next, campus: session.campus)');
    expect(swift('Shell')).toContain('if there { router.arrived(browser.tab) }');
    expect(swift('Shell')).toContain('.overlay { RideOver(motion: router.motion) }');
  });

  // On Dec 25 no bus came to the room at all, and its tab bar came and went by itself.
  it('is walked on a real phone, to the room and back from the feed and from the arcade', () => {
    const run = readFileSync(file('../../../../scripts/ios/pictures.mjs'), 'utf8');
    const stops = ['feed', ...(/const stops = \[([^\]]+)\]/.exec(run)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => (typeof m === 'string' ? m : m[1]!));
    const steps = new Set(stops.slice(1).map((to, i) => `${stops[i]} ${to}`));
    for (const step of ['feed room', 'room feed', 'arcade room', 'room arcade', 'feed arcade', 'arcade feed']) expect(steps, step).toContain(step);
    // Twice in a row: the second visit is the one that locked.
    expect(stops.filter((s) => s === 'room').length).toBeGreaterThan(1);
    expect(run).toContain('if (plain !== meant) bad.push(');
    // Before the hundred pictures, so a run cut short still has it, and nothing that fails in a picture ends the run.
    expect(run.indexOf("'-rehearse-walk'")).toBeGreaterThan(0);
    expect(run.indexOf("'-rehearse-walk'")).toBeLessThan(run.indexOf('of all) {'));
    expect(run).toMatch(/const shoot = \([^\n]*=> part\(name, async/);
    expect(run.split('async function part(')[1]?.split('\n}')[0]).toMatch(/try \{ await take\(\); \} catch \(error\) \{[^]*bad\.push\(/);
    // Every picture waits for the app's first question, and one with a question of its own for that one too; a phone that never asks still fails.
    const shot = run.split('const shoot = ')[1]?.split('\n});')[0] ?? '';
    expect(shot).toContain('const waiting = () => asked() === before || (asks && asked(asks) === wanted);');
    expect(shot.indexOf('waiting() && Date.now() < end')).toBeGreaterThan(shot.indexOf('await sleep(wait)'));
    expect(shot.indexOf('waiting() && Date.now() < end')).toBeLessThan(shot.indexOf("'screenshot'"));
    expect(shot).toMatch(/if \(asked\(\) === before\) bad\.push\(/);
    // The account's question comes first on every screen: the Daily has to have asked its own (DailyRoom does so whoever plays).
    expect(run).toContain("const OWN = { '/daily': 'GET /api/v1/daily ' };");
    expect(run).toContain('asks = OWN[screen]');
    expect(swift('Daily')).toContain('API.shared.get("/api/v1/daily")');
    // Every picture waits for the app's first question, and one with a question of its own for that one too; a phone that never asks still fails.
    const shot = run.split('const shoot = ')[1]?.split('\n});')[0] ?? '';
    expect(shot).toContain('const waiting = () => asked() === before || (asks && asked(asks) === wanted);');
    expect(shot.indexOf('waiting() && Date.now() < end')).toBeGreaterThan(shot.indexOf('await sleep(wait)'));
    expect(shot.indexOf('waiting() && Date.now() < end')).toBeLessThan(shot.indexOf("'screenshot'"));
    expect(shot).toMatch(/if \(asked\(\) === before\) bad\.push\(/);
    // One phone awake at a time: the one before is put away as the next is woken.
    expect(run.split('function turn(phone)')[1]?.split('\n}')[0]).toMatch(/simctl\('shutdown', up\);[^]*'bootstatus', phone, '-b'/);
    expect(readFileSync(file('../../../../scripts/ios/pictures.sh'), 'utf8')).not.toContain('simctl bootstatus');
    // What a stop comes to is `Ride.Stop`, held in apps/ios/Checks/RideChecks.swift. A tab that is still loading at the last look fails too (Dec 26: the arcade).
    expect(swift('Rehearsal')).toContain('stop.look(at: Date().timeIntervalSince(from), gone: router.motion.trip == nil || router.motion.leaving, over: router.motion.trip != nil)');
    expect(swift('Rehearsal')).toContain('Set(walk).filter { !router.motion.came($0) }');
  });
});
