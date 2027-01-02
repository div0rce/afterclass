// The You page in the iPhone app is the site's (docs/IOS.md §1a). Its doors and the streak's fire are written
// from here, and so is the list of streaks its card is held to: CI works each one out in Swift and compares
// (apps/ios/Checks/main.swift). After changing the fire, the doors or the card's arithmetic, run
// `npx vitest run src/platform/native-you.test.ts -u` in apps/web.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { LAPTOP_ON, PLACES, ROOM_DOORS, type RoomDoor } from './room-doors';
import { LAPTOP } from './room-laptop';
import { ROOMS, roomOfPath } from './rooms';
import { dueOf, iceLine, iceOf, stopsOf } from './streak-card';
import { FIRE_COLORS, FIRE_H, FIRE_STAGES, FIRE_W, fireStage } from './streak-fire';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const you = read('../../../ios/Afterclass/You.swift');
const page = read('../app/(platform)/you/page.tsx');

const daily = (goal: number, score: number, tickets = 30): platform.DailyTask => ({
  id: `d:${goal}`, label: `Score ${goal} points today on any game`, goal, progress: Math.min(score, goal), tickets, done: score >= goal,
});
type Changes = Partial<Omit<platform.StreakResponse, 'standing'>>;
const streak = (changes: Changes): platform.StreakResponse => {
  const s = {
    current: 7, best: 9, freezes: 1, maxFreezes: 2, freezePrice: 200, playedToday: false, freezesNeeded: 0, comebackDue: false, comebackTickets: 150,
    day: '2026-12-06', endsAt: '2026-12-07T05:00:00.000Z', timeZone: 'America/New_York', dailies: [daily(1, 4), daily(10, 4)],
    rules: [], freezeRule: platform.FREEZE_RULE, ...changes,
  };
  return { ...s, standing: platform.streakStanding(s) };
};
const CASES: ReadonlyArray<readonly [string, Changes]> = [
  ...[0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 99, 100, 1200].map((days) => [`of ${days} days`, { current: days, best: Math.max(9, days) }] as const),
  ['played today, with every freeze', { playedToday: true, freezes: 2, dailies: [daily(1, 250), daily(100, 250)] }],
  ['with a freeze about to go', { freezesNeeded: 1, freezes: 2 }],
  ['with both freezes about to go', { freezesNeeded: 2, freezes: 2 }],
  ['with no freeze', { freezes: 0 }],
  ['with more places for ice', { freezes: 2, maxFreezes: 4, freezesNeeded: 1 }],
  ['with a comeback due', { current: 0, comebackDue: true }],
  ['with no dailies', { dailies: [] }],
  ['with dailies out of order', { dailies: [daily(50, 20), daily(5, 20), daily(25, 20)] }],
  ['with two dailies of one goal', { dailies: [daily(10, 10, 5), { ...daily(10, 10, 9), id: 'd:10b' }] }],
];

describe('the You page in the iPhone app (docs/IOS.md §1a)', () => {
  it('has the site\'s fire, cell for cell', async () => {
    const letters = Object.keys(FIRE_COLORS);
    expect(letters.length).toBeLessThanOrEqual(36);
    const recolor = (row: string): string => [...row].map((ch) => (ch === '.' ? ch : letters.indexOf(ch).toString(36))).join('');
    const swift = [
      '// Written from the site\'s own fire (streak-fire.ts) by apps/web/src/platform/native-you.test.ts. Do not edit:',
      '// change it there, then run that test with `-u`.',
      '',
      'enum Fire {',
      `    static let width = ${FIRE_W}`,
      `    static let height = ${FIRE_H}`,
      '',
      '    /// A mark in a row is a place in here, in base 36; "." is clear.',
      `    static let palette = [${Object.values(FIRE_COLORS).map((c) => `"${c}"`).join(', ')}]`,
      '',
      '    struct Stage {',
      '        /// The first day of a streak that burns like this.',
      '        let from: Int',
      '        let rows: [String]',
      '    }',
      '',
      '    /// The stage a streak of this many days has reached.',
      '    static func stage(_ days: Int) -> Int { stages.lastIndex { days >= $0.from } ?? 0 }',
      '',
      '    static let stages: [Stage] = [',
      ...FIRE_STAGES.flatMap(({ from, rows }) => [`        Stage(from: ${from}, rows: [`, ...rows.map((row) => `            "${recolor(row)}",`), '        ]),']),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Fire.swift');
  });

  it('has the site\'s doors, in its order', async () => {
    const line = (d: RoomDoor): string => `Door(id: "${d.id}", place: .${d.place}, room: "${d.room}", label: "${d.label}", path: "${d.href}"${d.needs ? `, needs: .${d.needs}` : ''})`;
    const swift = [
      '// Written from the site\'s own doors (room-doors.ts, docs/ROOM.md §13) by apps/web/src/platform/native-you.test.ts.',
      '// Do not edit: change them there, then run that test with `-u`.',
      '',
      '/// A part of Afterclass that opens from a thing in the dorm.',
      'struct Door: Identifiable, Equatable {',
      '    /// A thing in the dorm to press.',
      `    enum Place: String, CaseIterable { case ${Object.keys(PLACES).join(', ')} }`,
      '    /// A door only some campuses have: it stands when the server says so.',
      `    enum Switch { case ${[...new Set(ROOM_DOORS.flatMap((d) => (d.needs ? [d.needs] : [])))].join(', ')} }`,
      '',
      '    let id: String',
      '    let place: Place',
      '    let room: String',
      '    let label: String',
      '    let path: String',
      '    var needs: Switch?',
      '',
      '    /// What a thing is called when it is read out.',
      `    static let names: [Place: String] = [${Object.entries(PLACES).map(([id, name]) => `.${id}: "${name}"`).join(', ')}]`,
      '    /// The piece the laptop comes on.',
      `    static let laptop = "${LAPTOP_ON}"`,
      '    /// The laptop by itself, for the floor of a room whose desk is put away (room-laptop.ts).',
      `    static let screen: (palette: [UInt32], rows: [String]) = ([${LAPTOP.palette.map((c) => `0x${c.slice(1).toUpperCase()}`).join(', ')}], [`,
      ...LAPTOP.rows.map((row) => `        "${row}",`),
      '    ])',
      '',
      '    static let all: [Door] = [',
      ...ROOM_DOORS.map((d) => `        ${line(d)},`),
      '    ]',
      '',
      '    /// The doors of one place that stand, in order.',
      '    static func at(_ place: Place, _ on: Set<Switch>) -> [Door] { all.filter { $0.place == place && ($0.needs.map(on.contains) ?? true) } }',
      '',
      '    /// Every door that stands, each address once.',
      '    static func list(_ on: Set<Switch>) -> [Door] {',
      '        var seen = Set<String>()',
      '        return all.filter { ($0.needs.map(on.contains) ?? true) && seen.insert($0.path).inserted }',
      '    }',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Doors.swift');
  });

  it('gives CI the site\'s answers for every kind of streak', async () => {
    const cases = CASES.map(([name, changes]) => {
      const answer = streak(changes);
      const stops = stopsOf(answer.dailies);
      return {
        name,
        answer,
        stage: fireStage(answer.current),
        ice: Array.from({ length: answer.maxFreezes }, (_, i) => iceOf(i, answer.freezes, dueOf(answer))),
        iceLine: iceLine(answer),
        fills: stops.map((stop) => stop.fill),
        daily: stops.map((stop) => stop.daily.id),
      };
    });
    await expect(`${JSON.stringify({ cases }, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/streak.json');
  });

  it('opens pages the site has, and every one the site\'s page opens', () => {
    const paths = [...you.matchAll(/"(\/[a-z][a-z/-]*)[^"]*"/g)].map((m) => m[1] ?? '').filter((path) => !path.startsWith('/api/'));
    for (const path of ['/signin', '/ambassadors', '/schools', '/shop']) expect(paths).toContain(path);
    for (const path of [...paths, ...ROOM_DOORS.map((d) => d.href)]) {
      const at = path.split('/')[1] ?? '';
      expect(existsSync(fileURLToPath(new URL(`../app/(platform)/${at}`, import.meta.url))), path).toBe(true);
      if (path !== '/u/') expect(roomOfPath(path) ?? (path === '/drops' ? 'drop' : null), path).not.toBeNull();
    }
  });

  it('says the site\'s words', () => {
    for (const words of ['Ambassadors', 'Add your campus', 'One account, every game.', "What's here"]) {
      expect(page, words).toContain(words);
      expect(you, words).toContain(words);
    }
    expect(ROOMS.admin.label).toBe('Staff desk');
    expect(read('../../../ios/Afterclass/Profile.swift')).toContain('Art.room("admin").label');
    expect(page).toContain('<ProfilePage');
    expect(you).toContain('Profile(handle:');
    const card = read('./streak.tsx').replace(/\s+/g, ' ');
    for (const words of ['Welcome back. Your first play today pays', 'day streak. ', 'Best streak ', 'Today ends in ']) {
      expect(card, words).toContain(words);
      expect(you, words).toContain(words);
    }
    // The deals from shops have a test of their own (native-deals.test.tsx).
    expect(page).toContain('MyCoupons');
    expect(you).toContain('DealList(');
  });

  it('prints no sentence about the streak: where it stands is only heard', () => {
    expect(you.match(/\.standing/g)).toHaveLength(1);
    expect(you).toMatch(/accessibilityLabel\([^\n]*\.standing/);
  });
});
