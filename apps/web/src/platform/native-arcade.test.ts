// The arcade in the iPhone app says what the site's says (docs/IOS.md §1j). Its lineup is one answer from the
// server for both (GET /api/v1/arcade); the few words and sums the phone works out for itself are listed here
// from the site's own code, and CI works each one out in Swift and compares (apps/ios/Checks/ArcadeChecks.swift).
// After changing one, bring apps/ios/Afterclass/Rules/Lineup.swift in line and run
// `npx vitest run src/platform/native-arcade.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { character, turns, type platform } from '@quad/core';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/arcade', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const { beatMs, nextToPlay, PLAY_MS } = await import('./arcade-motion');
const { countdownParts } = await import('./countdown');
const { coverOf } = await import('./covers');
const { dailyKeyLabel } = await import('./landing-client');
const { liveLine } = await import('./live');
const { ASKING, jumpHref, NextCardView, ROBBED } = await import('./next-card');
const { stand } = await import('./on-stage');
const { resetsAt, shares } = await import('./rivalry');
const { SlotLineView } = await import('./sponsor-line');

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const swift = (name: string): string => read(`../../../ios/Afterclass/${name}.swift`);
const at = (iso: string): number => Date.parse(iso);

// ---- The live line -------------------------------------------------------------------------------------

const ZONES = ['America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Europe/London'];
/** Monday 2026-12-07, 9 to 10 PM in New York; one across noon; one in daylight time; one on the night the clocks go back. */
const WINDOWS = {
  evening: { startsAt: '2026-12-08T02:00:00.000Z', endsAt: '2026-12-08T03:00:00.000Z', live: false },
  finals: { startsAt: '2026-12-08T02:00:00.000Z', endsAt: '2026-12-08T03:00:00.000Z', live: false, reason: 'Finals week study break', reasonShort: 'study break' },
  noon: { startsAt: '2026-07-14T15:30:00.000Z', endsAt: '2026-07-14T17:00:00.000Z', live: false },
  back: { startsAt: '2026-11-01T17:00:00.000Z', endsAt: '2026-11-01T18:30:00.000Z', live: false },
} as const;
const LOOKS: ReadonlyArray<readonly [keyof typeof WINDOWS | null, number | null, string]> = [
  ['evening', 12, '2026-12-07T23:00:00.000Z'], ['evening', 1, '2026-12-08T02:20:00.000Z'], ['evening', null, '2026-12-07T23:00:00.000Z'],
  ['evening', null, '2026-12-06T15:00:00.000Z'], ['evening', null, '2026-12-05T15:00:00.000Z'], ['evening', null, '2026-12-08T02:20:00.000Z'],
  ['evening', null, '2026-12-08T03:00:00.000Z'], ['finals', null, '2026-12-07T23:00:00.000Z'], ['finals', null, '2026-12-08T02:20:00.000Z'],
  ['finals', 7, '2026-12-08T02:20:00.000Z'], ['finals', 7, '2026-12-07T23:00:00.000Z'], ['noon', null, '2026-07-14T12:00:00.000Z'],
  ['noon', null, '2026-07-14T16:00:00.000Z'], ['back', null, '2026-10-31T17:00:00.000Z'], ['back', null, '2026-11-01T04:30:00.000Z'],
  [null, null, '2026-12-07T23:00:00.000Z'], [null, 40, '2026-12-07T23:00:00.000Z'],
];
const live = LOOKS.flatMap(([name, here, now]) => ZONES.map((zone) => {
  const window: platform.LiveWindow | null = name ? WINDOWS[name] : null;
  const line = liveLine({ id: 'quad', here, minPlayers: 5, window }, at(now), zone);
  return { zone, now: at(now), game: { id: 'quad', here, window }, line: line ? { text: line.text, label: line.label, lit: line.lit } : null };
}));

// ---- What the character says ---------------------------------------------------------------------------

const QUAD = 'https://quad.example.test';
const NOW = at('2026-12-25T20:00:00.000Z');
const place = (x: number, cells: number, painters: number, ago: number): platform.PulseSpot => ({ x, y: 90, w: 9, h: 14, cells, painters, latestAt: NOW - ago });
/** A next step in a game, one that is worth a line and one that only has its tagline. */
const STEPS: readonly turns.GameTurn[] = [
  { game: 'bus', name: 'Last Bus', tagline: 'Shove your way on.', path: '/bus', turn: { kind: 'save', item: 'shoes', level: 1, more: 12 } },
  { game: 'ground', name: 'Common Ground', tagline: 'Promise first. Find out after.', path: '/ground', turn: { kind: 'camp', day: 4, waited: true } },
  { game: 'list', name: 'Not on the List', tagline: 'Talk your way into the party.', path: '/list', turn: { kind: 'plain' } },
];
const CARDS: readonly platform.NextCard[] = [
  { kind: 'play_quad' }, { kind: 'territory', cells: 1 }, { kind: 'territory', cells: 14 }, { kind: 'territory', cells: 1250 },
  { kind: 'territory', cells: 21, pulse: { regions: [place(120, 12, 3, 20_000), place(7, 5, 1, 61_000), place(300, 1, 1, 3_700_000)], more: 3 } },
  { kind: 'territory', cells: 4, pulse: { regions: [place(40, 4, 2, 200_000_000)], more: 0 } },
  { kind: 'territory', cells: 4, pulse: { regions: [], more: 0 } },
  { kind: 'plus_offer' }, { kind: 'store_offer' },
  ...STEPS.map((step): platform.NextCard => ({ kind: 'play_game', game: step.game, name: step.name, ...turns.wordsOf(step, 'America/New_York') })),
];
/** The words inside every element of one class, tags taken out. */
function words(html: string, cls: string): string[] {
  const found: string[] = [];
  for (const m of html.matchAll(new RegExp(`<(\\w+)[^>]*class="${cls}"[^>]*>`, 'g'))) {
    // Up to the tag that closes this one.
    let depth = 1;
    const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'g');
    tags.lastIndex = m.index + m[0].length;
    for (let t = tags.exec(html); t; t = tags.exec(html)) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        found.push(html.slice(m.index + m[0].length, t.index).replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim());
        break;
      }
    }
  }
  return found;
}
const notes = CARDS.flatMap((card) => [true, false].map((quadOnTop) => {
  const html = renderToStaticMarkup(createElement(NextCardView, { card, quadUrl: QUAD, quadOnTop, look: character.STARTERS[0]!, now: NOW }));
  const pulse = card.kind === 'territory' ? card.pulse : undefined;
  return {
    card, quadOnTop,
    said: words(html, 'ac-whatnext-text')[0]!, go: words(html, 'ac-whatnext-go')[0] ?? null, note: words(html, 'ac-whatnext-note')[0] ?? null,
    spots: words(html, 'ac-pulse-where'), why: words(html, 'ac-pulse-why'), foot: words(html, 'ac-pulse-note')[0] ?? null,
    links: (pulse?.regions ?? []).map((r) => jumpHref(QUAD, r)),
  };
}));

// ---- Who stands on the stage ---------------------------------------------------------------------------

/** Every note the server has, and none: a sponsor's line among them, which is never the character's to say. */
const STAGE_CARDS: ReadonlyArray<platform.NextCard | null> = [
  null, { kind: 'play_quad' }, { kind: 'territory', cells: 14 }, CARDS[4]!, CARDS[6]!,
  { kind: 'sponsor_offer', id: 'p1', sponsor: 'A shop', text: 'Coffee till late.', href: '/api/v1/slots/click/p1' },
  { kind: 'plus_offer' }, { kind: 'store_offer' },
  // A next step in another game needs no Quad to go to.
  CARDS.find((card) => card.kind === 'play_game')!,
];
/** Every visit there is: a game on the stage or none, who is looking, whether Quad can be played, and each of those notes. */
const stage = [true, false].flatMap((on) => (['in', 'out', 'loading'] as const).flatMap((who) => [true, false].flatMap((hint) => [true, false].flatMap((quad) => STAGE_CARDS.map((card) => {
  const { figure, says, off } = stand({ stage: on, who, hint, card, quad });
  return { stage: on, who, hint, quad, card, figure, says: says?.kind ?? null, off };
})))));

// ---- The rest ------------------------------------------------------------------------------------------

const slot = (line: platform.SlotLine) => {
  const html = renderToStaticMarkup(createElement(SlotLineView, { line }));
  return { line, tag: words(html, 'ac-slot-tag')[0]!, key: words(html, 'ac-slot-go')[0]!.split(' ')[0]! };
};
const SHELF = ['a', 'b', 'c'];
const standing = (points: readonly number[]): platform.CampusStanding[] => points.map((p, i) => ({ slug: `s${i}`, name: `Campus ${i}`, rank: i + 1, points: p, players: 3 }));

const cases = {
  now: NOW,
  live,
  notes,
  stage,
  faces: { play_quad: ASKING, territory: ROBBED },
  /** What is offered at the end of a round, as the server sends it. */
  after: [...STEPS.map((step) => ({ next: { game: step.game, name: step.name, ...turns.wordsOf(step, 'America/New_York') } })), { next: null }],
  slots: [
    slot({ kind: 'sponsor', id: 'p1', sponsor: 'A shop', text: 'Coffee till late.', href: '/api/v1/slots/click/p1' }),
    slot({ kind: 'house', id: 'h1', text: 'Every game free.', cta: 'Look', href: '/plus' }),
  ],
  daily: ([['ready', 200], ['playing', 200], ['done', 200], ['closed', 200], [undefined, 404], [undefined, 0], [undefined, 500]] as const).map(([status, http]) => ({ status: status ?? null, http, ...dailyKeyLabel(status, http) })),
  countdowns: [0, 999, 1000, 61_000, 3_599_000, 90_061_000, 700_000_000, -5000].map((ms) => {
    const { days, hours, minutes, seconds } = countdownParts(new Date(NOW + ms).toISOString(), NOW);
    return { until: new Date(NOW + ms).toISOString(), left: [days, hours, minutes, seconds] };
  }),
  turns: [[], ['a'], SHELF].flatMap((on) => [null, 'a', 'c', 'gone'].map((last) => ({ on, last, next: nextToPlay(on, last), beat: beatMs(on.length) / 1000 }))),
  play: PLAY_MS / 1000,
  rivalries: ([[500, 250, 3], [0, 0]] as const).map((points) => ({
    rivalry: { weekEnd: '2026-12-28T00:00:00.000Z', campuses: standing(points) }, shares: shares(standing(points)),
    resets: ZONES.map((zone) => ({ zone, text: resetsAt('2026-12-28T00:00:00.000Z', zone) })),
  })),
};

describe('the arcade in the iPhone app', () => {
  it('is held to the site\'s own words and sums', async () => {
    // Enough of each kind that a change to any of them shows.
    expect(new Set(live.map((c) => c.line?.text)).size).toBeGreaterThan(25);
    expect(notes.every((n) => n.said.length > 0)).toBe(true);
    expect(notes.flatMap((n) => n.spots)).toHaveLength(8);
    // Somebody on every stage, each of the three there is, and every place a note can go.
    expect(stage.filter((s) => s.stage).every((s) => s.figure !== null)).toBe(true);
    expect(new Set(stage.map((s) => s.figure))).toEqual(new Set(['you', 'nobody', 'wait', null]));
    expect(new Set(stage.map((s) => s.off))).toEqual(new Set(['ticket', 'places', 'band', null]));
    // Everything the character says for themselves, and never a sponsor's line.
    expect(new Set(stage.map((s) => s.says))).toEqual(new Set([null, 'play_quad', 'territory', 'plus_offer', 'store_offer', 'play_game']));
    const text = `{\n${Object.entries(cases).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;
    await expect(text).toMatchFileSnapshot('../../../ios/Checks/arcade.json');
  });

  it('says the page\'s own fixed words, and no others in their place', () => {
    const plain = (text: string): string => text.replace(/&apos;/g, "'").replace(/\s+/g, ' ');
    const site = plain(['landing.tsx', 'top-played.tsx', 'rivalry.tsx', 'sponsor-line.tsx', 'next-card.tsx'].map((file) => read(file)).join('\n'));
    const app = plain(['Arcade', 'ArcadeNote', 'SlotTicket', 'Rules/Lineup', 'Rules/SlotLine', 'Bar'].map(swift).join('\n'));
    for (const words of [
      'New game every week.', 'Play now', 'Starts in', "Don't see your school?", 'Ask for it. Every student who asks is counted.',
      'Bring Afterclass to your campus', 'Campus rivalry', "This week's points, every game. Resets ", 'Presented by ', 'Get this deal',
      'Sign in to get this deal.', 'It is also under You.', 'For 18 or older. Everything free stays free.', 'Where it changed', 'Top played this week', "What's on", ' played',
    ]) {
      expect(site, `the site no longer says "${words}"`).toContain(words);
      expect(app, `the app does not say "${words}"`).toContain(words);
    }
  });

  it('selects each extra arcade and visitor picture by its saved name', () => {
    const pictures = read('../../../../scripts/ios/pictures.mjs');
    const shots = pictures.split('for (const [name, ...args] of [')[1]?.split('\n}')[0] ?? '';
    for (const name of ['arcade-shelf', 'arcade-foot', 'start', 'arcade-offer', 'arcade-deal', 'arcade-adults']) {
      expect(shots).toContain(`['swift-${name}',`);
    }
    expect(shots).toContain('await part(name,');
    expect(shots).toContain('path.join(OUT, `${name}.png`)');
    // The picture that is there for one game has it first on the shelf: further down it was out of the picture, which passed all the same (2027-01-02).
    expect(shots).toContain("['swift-arcade-adults', session, '-rehearse-at', 'shelf']");
    expect(shots).toContain("withGames({ ...onlyDaily, deadline: { enabled: true, app: true } }, picture)");
  });

  it('photographs the stage with everything that can stand on it, each picture held to who the app says is there', async () => {
    const { stages } = (await import('../../../../scripts/ios/stages.mjs')) as {
      stages: (now?: number) => ReadonlyArray<{ name: string; on: string | null; card: platform.NextCard | null; words: string; games?: Record<string, { enabled: boolean }>; sizes?: boolean }>;
    };
    const rows = stages(NOW);
    // What the app says of its own stage (`Rehearsal.stood`), worked out here from the site's rule: the camera never
    // waits for a sentence the rule cannot say, and a rule that changes fails here before it fails an hour of pictures.
    const told = rows.map(({ on, card }) => {
      const { figure, says, off } = stand({ stage: on !== null, who: 'in', hint: true, card, quad: on === 'quad' });
      return { figure, says: says?.kind ?? null, off, words: `${figure ? `${figure} ${says?.kind ?? 'idle'} on ${on}` : 'no stage'}${off ? `, ${off} off it` : ''}` };
    });
    expect(rows.map((row) => row.words)).toEqual(told.map((one) => one.words));
    const rehearsal = swift('Rehearsal');
    expect(rehearsal).toContain('"\\($0.rawValue) \\(stand.says?.kind.rawValue ?? "idle") on \\(cover ?? "a stage with no game yet")" } ?? "no stage"');
    expect(rehearsal).toContain('stand.off.map { ", \\($0.rawValue) off it" }');
    expect(rehearsal).toContain('appending(path: "stand.txt")');
    // Idle and everything they say for themselves, a sponsor's ticket and the places off the stage, the band with no
    // stage, and the stage with Quad's board on it and with another game's scene.
    expect(new Set(told.map((one) => one.says))).toEqual(new Set([null, 'play_quad', 'territory', 'plus_offer', 'play_game']));
    expect(new Set(told.map((one) => one.off))).toEqual(new Set([null, 'ticket', 'places', 'band']));
    expect(new Set(rows.map((row) => row.on))).toEqual(new Set(['quad', 'bracket', null]));
    expect(rows.filter((row) => row.card === null).map((row) => row.on)).toEqual(['quad', 'bracket']);
    expect(rows.filter((row) => row.card?.kind === 'play_game').map((row) => row.on)).toEqual(['quad', 'bracket', null]);
    // Another game is on the stage because the games file says so, for that picture alone.
    for (const row of rows) expect(row.games?.quad?.enabled ?? true, row.name).toBe(row.on === 'quad');
    expect(new Set(rows.map((row) => row.name)).size).toBe(rows.length);
    for (const row of rows) expect(row.name).toMatch(/^swift-arcade-[a-z-]+$/);
    // The longest line, over the board and under a scene, on the smallest and the largest phone too.
    expect(rows.filter((row) => row.sizes).map((row) => row.name)).toEqual(['swift-arcade-step', 'swift-arcade-scene-step']);

    const pictures = read('../../../../scripts/ios/pictures.mjs');
    expect(pictures).toContain('for (const { name, card, words, games } of stages()) await stage(PHONE, name, card, words, games);');
    expect(pictures).toContain('for (const { name, card, words, games } of stages().filter((one) => one.sizes)) await stage(phone, `${name}-${size}`, card, words, games);');
    const take = pictures.split('async function stage(phone, name, card, words, games) {')[1]?.split('\n}')[0] ?? '';
    // The run forgets the last picture's word before the app starts, waits for this one's, and fails without it.
    expect(take).toMatch(/rmSync\(note, \{ force: true \}\);\n\s*simctl\('launch', phone, BUNDLE, '-rehearse-session', session, '-rehearse-open', '\/arcade', '-rehearse-note', JSON\.stringify\(\{ decisionId: '', card \}\)\);/);
    expect(take).toContain('if (said() !== words) bad.push(');
    expect(take).toContain('if (!(await withGames(games, take))) bad.push(');
    // The note on the launch line is only ever read by a build for the camera, and nothing is told the server of it.
    expect(swift('ArcadeFloor')).toMatch(/#if DEBUG\n[^#]*if let given = Rehearsal\.note \{ return \(note, decision\) = \(given\.card, nil\) \}\n\s*#endif/);
    expect(swift('Arcade')).toMatch(/#if DEBUG\n[^#]*\.onChange\(of: Stood\(stand: stand, cover: floor\.page\?\.top\?\.cover\), initial: true\) \{ _, now in Rehearsal\.stood\(now\.stand, on: now\.cover\) \}\n\s*#endif/);
    expect(rehearsal.startsWith('// Only in a debug build')).toBe(true);
    expect(rehearsal).toMatch(/\n#if DEBUG\nimport SwiftUI/);
  });

  it('photographs a part of the page only once the app has scrolled to it', () => {
    // Dec 27: scrolled after a fixed five seconds, a page still on its way had no shelf and no foot, and both pictures were of its top.
    const app = swift('Arcade');
    const shots = read('../../../../scripts/ios/pictures.mjs').split('for (const [name, ...args] of [')[1]?.split('\n}')[0] ?? '';
    const parts = [...shots.matchAll(/'-rehearse-at', '(\w+)'/g)].map((m) => m[1]!);
    expect(new Set(parts)).toEqual(new Set(['shelf', 'foot', 'slot']));
    for (const part of parts) expect(app).toContain(`.id("${part}")`);
    expect(app).toMatch(/while floor\.page == nil \|\| !floor\.slotAsked \{[\s\S]*?reader\.scrollTo\(at, anchor: \.top\)\n\s*Rehearsal\.reached\(at\)/);
    // The run forgets the last picture's word before the app starts, waits for this one's, and fails without it.
    expect(shots).toMatch(/rmSync\(there, \{ force: true \}\);\n\s*simctl\('launch'/);
    expect(shots).toContain('if (to && !came()) bad.push(');
    expect(swift('Rehearsal')).toContain('appending(path: "at.txt")');
  });

  it('counts the campus standing being shown, as the page does', () => {
    const cards = [...read('rivalry.tsx').matchAll(/<SurfaceView id="([^"]+)"/g)].map((m) => m[1]);
    expect(cards).toEqual(['card.rivalry']);
    // Hung on the card itself, so a week with no standing counts nothing.
    expect(swift('Arcade')).toMatch(/Standing\(rivalry: rivalry\)[^\n]*\.onAppear \{ Views\.count\("card\.rivalry"\) \}/);
  });

  it('starts a deal over for another offer and another player', () => {
    // SwiftUI keeps a view's state while it stays in its place, so without this the last player's deal stays up.
    expect(swift('SlotTicket')).toMatch(/CouponOffer\(id: line\.id[^\n]*\.id\(line\.claim\(by: player\)\)/);
    expect(swift('Arcade')).toContain('.onChange(of: handle) { deals.clear() }');
    // One asked for before the switch and answered after it is nobody's here.
    expect(swift('Deals')).toMatch(/func clear\(\) \{[^}]*player \+= 1/);
    expect(swift('Deals')).toMatch(/let asked = player\n[^\n]*\/slots\/coupon\/[^\n]*\n\s*guard asked == player else \{ return nil \}/);
  });

  it('turns a deal to the cashier from the page, so another line in the slot never takes it down', () => {
    // The slot is asked again each time the page comes up, also while a deal is up at the counter.
    expect(swift('Arcade')).toMatch(/@StateObject private var deals = Deals\(\)[\s\S]*\.fullScreenCover\(item: \$deals\.open\) \{ deal in DealCover\(/);
    expect(swift('SlotTicket')).not.toMatch(/Deals\(\)|DealCover\(/);
    // What a deal says and does next is Rules/Deal.swift's, held to the site by native-deals.test.tsx.
    expect(swift('SlotTicket')).toContain('Button(key) { deals.show(deal) }');
    expect(swift('SlotTicket')).toContain('Text("\\(deal.line) It is also under You.")');
  });

  it('lets the bus from a room drive off, with games to show or only a refusal', () => {
    expect(swift('Arcade')).toContain('.onChange(of: floor.page != nil || floor.refusal != nil, initial: true)');
    expect(swift('Arcade')).toContain('router.arrived(.arcade)');
  });

  it('keeps the page that is on its way when the player looks in and leaves', () => {
    const floor = swift('ArcadeFloor');
    // Dec 26: asked for anew at every visit, it was never there in three visits of three seconds.
    expect(floor.match(/API\.shared\.get\("\/api\/v1\/arcade"\)/g)).toHaveLength(1);
    expect(floor).toContain('let task = coming ?? Task { try await API.shared.get("/api/v1/arcade") }');
    expect(floor).toContain('let answer = try await lineup()');
    // The visit that is over asks for nothing more: it would use up the slot's one turn.
    expect(floor).toMatch(/if page != answer \{ page = answer \}[\s\S]*guard !Task\.isCancelled, player == self\.player else \{ return \}\n\s*async let note/);
  });

  it('has the picture of every game it can be sent', () => {
    const drawings = JSON.parse(read('../../../ios/Afterclass/Drawings.json')) as Record<string, unknown>;
    for (const cover of ['quad', 'rps', 'bracket', 'hunt', 'valentine', 'squirrels', 'list', 'exam', 'sandwich', 'party', 'ground', 'encore', 'sixdegrees', 'outbreak', 'hitman', 'button']) {
      expect(coverOf(cover), cover).toBeDefined();
      expect(drawings[`cover.${cover}`], cover).toBeDefined();
      if (coverOf(cover)?.Stage) expect(drawings[`stage.${cover}`], `${cover}'s stage`).toBeDefined();
    }
  });
});
