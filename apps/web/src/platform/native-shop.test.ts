// The Shop in the iPhone app is the site's (docs/IOS.md §1a). Its aisles and the words for a thing are written
// from here, and so is a stocked shop with the site's own answers: CI works every one out in Swift and compares
// (apps/ios/Checks/ShopChecks.swift). After changing an aisle, a tag, an order or a size, run
// `npx vitest run src/platform/native-shop.test.ts -u` in apps/web.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { art, platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { ROOMS } from './rooms';
import { COUNTERS, countersOpen } from './shop-counters';
import { placeOf, settled } from './shop-tray';
import { AISLES, FREEZE, PIECE_CELL, aisleOf, askedFor, cellSize, closing, leaving, rankOf, snug, spoken, stock, tagOf } from './shopfront';
import { KIND_LABEL, RARITY } from './wardrobe';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const shop = read('../../../ios/Afterclass/Shop.swift');
const tray = read('../../../ios/Afterclass/ShopTray.swift');
const kinds = Object.keys(KIND_LABEL) as art.ItemKind[];
const rank = (kind: art.ItemKind, rarity: string): string => rankOf({ kind, rarity } as Pick<platform.ShopItem, 'kind' | 'rarity'>);

const NOW = '2027-01-20T12:00:00.000Z';
const dot = { type: 'pixels', palette: ['#ffd635'], rows: ['0'] } as unknown as art.ItemArt;
const thing = (id: string, over: Partial<platform.ShopItem> = {}): platform.ShopItem => ({ id, kind: 'furniture', name: id, rarity: 'common', price: 50, art: dot, shelves: [], ...over });
const ITEMS: readonly platform.ShopItem[] = [
  ...kinds.map((kind, i) => thing(`a ${kind}`, { kind, rarity: Object.keys(RARITY)[i % Object.keys(RARITY).length] as platform.ShopItem['rarity'], price: 100 * i })),
  thing('worn', { kind: 'frame', slot: 'frame', price: 1500 }),
  thing('dear', { price: 1_250_000 }),
  thing('one ticket', { price: 1 }),
  thing('alike 1', { price: 70 }),
  thing('alike 2', { price: 70 }),
  thing('earned', { price: null }),
  thing('gone', { left: 0, price: 10 }),
  thing('mine', { owned: true, price: 5 }),
  thing('mine and gone', { owned: true, left: 0 }),
  thing('mine and earned', { owned: true, price: null }),
  thing('few', { left: 3 }),
  thing('many', { left: 1200 }),
  thing('few and leaving', { left: 2, until: '2027-01-21T12:00:00.000Z' }),
  thing('leaving', { until: '2027-02-01T05:00:00.000Z' }),
  thing('leaving, earned', { until: '2027-02-01T05:00:00.000Z', price: null }),
  thing('in the window', { left: 9, shelves: ['featured'], kind: 'banner' }),
  thing('also in the window', { shelves: ['new', 'featured'], kind: 'frame', price: 5 }),
  thing('by a student', { shelves: ['community'], kind: 'title', creator: 'mira' }),
];
const DRAWINGS: ReadonlyArray<readonly string[]> = [
  ['....', '.0..', '.01.', '....'],
  ['0'],
  ['..', '..'],
  ['...1', '....', '0...'],
  Array.from({ length: 68 }, () => '.'.repeat(128)),
  Array.from({ length: 9 }, () => '0'.repeat(300)),
];

describe('the Shop in the iPhone app (docs/IOS.md §1a)', () => {
  it('has the site\'s aisles, and its words for a thing', async () => {
    const swift = [
      '// Written from the site\'s own shop (shopfront.tsx) by apps/web/src/platform/native-shop.test.ts. Do not edit:',
      '// change it there, then run that test with `-u`.',
      '',
      'struct Aisle: Identifiable, Equatable {',
      '    let key: String',
      '    let label: String',
      '    let icon: String',
      '    var id: String { key }',
      '',
      '    /// From left to right.',
      '    static let all: [Aisle] = [',
      ...AISLES.map((a) => `        Aisle(key: "${a.key}", label: "${a.label}", icon: "${a.icon}"),`),
      '    ]',
      '',
      '    /// Where a kind of thing stands.',
      '    static let of: [String: String] = [',
      ...kinds.map((kind) => `        "${kind}": "${aisleOf({ kind, shelves: [] })}",`),
      '    ]',
      '',
      '    /// "Epic frame" is a rank and a kind.',
      '    static let ranks: [String: String] = [',
      ...Object.entries(RARITY).map(([key, { label }]) => `        "${key}": "${label}",`),
      '    ]',
      '    static let kinds: [String: String] = [',
      ...kinds.map((kind) => `        "${kind}": "${rank(kind, 'common').replace('Common ', '')}",`),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Aisles.swift');
  });

  it('has the site\'s counters, in its order', async () => {
    const swift = [
      '// Written from the site\'s own list (shop-counters.ts) by apps/web/src/platform/native-shop.test.ts. Do not edit:',
      '// change it there, then run that test with `-u`.',
      '',
      '/// A counter of the shop: each has its own address, and all stand in one row (ShopRow.swift).',
      'struct ShopCounter: Identifiable, Equatable {',
      '    enum Switch { case market }',
      '',
      '    let id: String',
      '    let room: String',
      '    let label: String',
      '    let path: String',
      '    /// Stands only when the server says it is open.',
      '    var needs: Switch?',
      '',
      '    /// From left to right.',
      '    static let all: [ShopCounter] = [',
      ...COUNTERS.map((c) => `        ShopCounter(id: "${c.id}", room: "${c.room}", label: "${c.label}", path: "${ROOMS[c.room].href}"${c.needs ? `, needs: .${c.needs}` : ''}),`),
      '    ]',
      '',
      '    /// The counters that stand. The one the player is at always does, so a closed one can still say it is closed.',
      '    static func open(market: Bool, here: String) -> [ShopCounter] { all.filter { $0.needs == nil || market || $0.room == here } }',
      '',
      '    /// Whether a page is one of the counters.',
      '    static func stands(at path: String) -> Bool { all.contains { $0.path == path } }',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Counters.swift');
  });

  it('puts the row on every counter drawn in Swift, and steps along it without a way back through each', () => {
    const screens = read('../../../ios/Afterclass/Screens.swift');
    const row = read('../../../ios/Afterclass/ShopRow.swift');
    const drawn = COUNTERS.filter((c) => screens.includes(`case "${ROOMS[c.room].href}":`));
    expect(drawn.map((c) => c.id)).toEqual(['shelves', 'yours']);
    for (const c of drawn) expect(shop + read('../../../ios/Afterclass/Locker.swift')).toContain(`ShopRow(here: "${c.room}")`);
    expect(row).toContain('"The shop\'s counters"');
    expect(read('./shop-row.tsx')).toContain("The shop's counters");
    expect(row).toContain('router.along(to: counter.path)');
    // Jan 2, 2027: it went to its counter once, before Resale was there, and the locker's own key ended up past the edge.
    expect(row).toContain('.onChange(of: open.map(\\.id), initial: true) { Task { row.scrollTo(here, anchor: .center) } }');
    expect(read('../../../ios/Afterclass/Session.swift')).toContain('var market: Bool?');
  });

  it('gives CI the site\'s answers for a stocked shop', async () => {
    const now = Date.parse(NOW);
    const tickets = 500;
    const answers = {
      now: NOW,
      tickets,
      things: ITEMS.map(({ art: _, ...item }) => {
        const full = { ...item, art: dot };
        const home = placeOf(full);
        return {
          item,
          rank: rankOf(full),
          spoken: spoken(full, now),
          player: tagOf(full, tickets),
          visitor: tagOf(full, null),
          ...('wear' in home ? {} : { path: home.href, key: home.label }),
        };
      }),
      asked: ['', 'gone', 'dear', 'by%20a%20student', 'mine', 'crews', 'yours', 'window', 'titles', FREEZE, '%E0%A4%A'].map((spot) => ({ spot, ...(askedFor(`#${spot}`, ITEMS) ?? {}) })),
      counters: [true, false].flatMap((market) => (['shop', 'market', 'locker'] as const).map((here) => ({ market, here, ids: countersOpen({ market }, here).map((c) => c.id) }))),
      aisles: stock(ITEMS).map((a) => ({ key: a.key, items: a.items.map((i) => i.id) })),
      leaving: leaving(ITEMS).map((i) => i.id),
      closing: ['2027-01-20T12:00:01.000Z', '2027-01-20T13:00:00.000Z', '2027-01-20T13:00:00.001Z', '2027-01-21T11:59:59.000Z', '2027-01-21T12:00:00.000Z', '2027-01-23T11:00:00.000Z', '2027-01-20T11:00:00.000Z'].map((until) => ({ until, says: closing(until, now) })),
      drawings: DRAWINGS.map((rows) => ({ rows, snug: snug(rows), shelf: cellSize(rows, { w: 112, h: 100 }), low: cellSize(rows, { w: 112, h: 72 }, PIECE_CELL / 2), tray: cellSize(rows, { w: 192, h: 128 }) })),
      settled: [0, 200, 201, 400, 401, 409, 410, 429, 499, 500, 502, 503].map((status) => ({ status, ends: settled({ ok: status >= 200 && status < 300, status }) })),
    };
    await expect(`${JSON.stringify(answers, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/shop.json');
  });

  it('says the site\'s words', () => {
    const page = `${read('./shopfront.tsx')}${read('./shop-tray.tsx')}${read('../app/(platform)/shop/page.tsx')}`.replace(/\s+/g, ' ');
    const app = shop + tray;
    for (const words of [
      'Draw your own', 'Open your locker', 'Try again', "The shop didn't open.", 'Being stocked. Come back soon.', 'Streak freeze', 'Try it in your room', 'Covers one missed day, by itself.',
      'You are wearing it.', 'Wear it', 'Putting it on…', 'Buying…', 'Get it', 'Buy', 'Back', 'Done', 'Sold out.', 'Earned, not sold.', 'Report this item', 'Find a game',
      'Tickets come from playing. Tickets are not sold on their own.', "It's yours.", 'You need ', 'You have ', '. After, ', 'Spend ', 'Yours.', ', the most',
    ]) {
      expect(page, words).toContain(words);
      expect(app, words).toContain(words);
    }
    expect(app).not.toMatch(/"\$\d|\$\d[\d.,]*\d|USD/);
  });

  it('asks the site\'s addresses, sends the price it showed, and names the purchase', () => {
    expect(tray).toContain('"/api/v1/shop/\\(item.id.escaped)/buy"');
    expect(tray).toContain('"/api/v1/streak/freezes"');
    expect(tray.match(/body: Offered\(expectedPrice: /g)).toHaveLength(2);
    expect(tray.match(/headers: \["Idempotency-Key": key\]/g)).toHaveLength(2);
    expect(read('../../../ios/Afterclass/Rules/Store.swift')).toContain(`static let freeze = "${FREEZE}"`);
    expect(read('../../../ios/Afterclass/Rules/Store.swift')).toContain(`static let pieceCell = ${PIECE_CELL}.0`);
  });

  it('opens pages the site has, and the freeze from the streak card', () => {
    const paths = [...(shop + tray).matchAll(/"(\/[a-z][a-z/-]*)[^"]*"/g)].map((m) => m[1] ?? '').filter((path) => !path.startsWith('/api/'));
    expect(paths).toEqual(expect.arrayContaining(['/workshop', '/locker', '/arcade', '/signin', '/room', '/u/']));
    for (const path of paths) expect(existsSync(fileURLToPath(new URL(`../app/(platform)/${path.split('/')[1]}`, import.meta.url))), path).toBe(true);
    expect(read('../../../ios/Afterclass/You.swift')).toContain(`router.open("/shop#${FREEZE}")`);
    expect(read('../../../ios/Afterclass/Router.swift')).toContain('spot: url.fragment');
  });

  it('photographs places that are in the shop', () => {
    const parts = /'\/shop': \[([^\]]*)\]/.exec(read('../../../../scripts/ios/pictures.mjs'))?.[1]?.split(',').map((part) => part.trim().slice(1, -1)) ?? [];
    expect(parts).toEqual(expect.arrayContaining(['tray', 'sure', 'freeze']));
    const known = [...AISLES.map((aisle) => aisle.key as string), ...[...shop.matchAll(/case ("[a-z]+"(?:, "[a-z]+")*):/g)].flatMap((m) => (m[1] ?? '').split(', ').map((name) => name.slice(1, -1)))];
    for (const part of parts) expect(known, part).toContain(part);
  });

  it('puts no empty boards under the window', () => {
    expect(read('./shopfront.tsx')).toContain("a.key !== 'window' || counter.length > 0 || freeze ?");
    expect(shop).toMatch(/if !leaving\.isEmpty \|\| freeze != nil \{\s*Boards\(/);
  });

  // The app is one build and the checks are another: the rules with their own files (docs/IOS.md §4).
  it.each([{ part: 'the app', roots: ['../../../ios/Afterclass'] }, { part: 'the checks', roots: ['../../../ios/Afterclass/Rules', '../../../ios/Checks'] }])('shares no type name between two files of $part, which only a Mac would notice', ({ roots }) => {
    const seen = new Map<string, { file: string; hidden: boolean }[]>();
    for (const file of roots.flatMap((at) => { const root = fileURLToPath(new URL(at, import.meta.url)); return readdirSync(root, { recursive: true, encoding: 'utf8' }).map((name) => `${root}/${name}`); }).filter((name) => name.endsWith('.swift'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/^(?:@\w+(?:\([^)]*\))? )*(private |fileprivate )?(?:final )?(?:struct|class|enum|protocol|actor|typealias) (\w+)/gm)) {
        seen.set(m[2] ?? '', [...(seen.get(m[2] ?? '') ?? []), { file, hidden: m[1] !== undefined }]);
      }
    }
    expect(seen.size).toBeGreaterThan(50);
    expect([...seen].filter(([, at]) => at.length > 1 && at.some((one) => !one.hidden)).map(([name, at]) => `${name}: ${at.map((one) => one.file.split('/ios/')[1]).join(', ')}`)).toEqual([]);
  });

  it('puts the freeze up with the shelves, so nothing on them moves over for it', () => {
    const load = /private func load\(\) async \{([\s\S]*?)\n {4}\}\n/.exec(shop)?.[1] ?? '';
    expect(load.indexOf('await (purse, ice)')).toBeGreaterThan(0);
    expect(load.indexOf('await (purse, ice)')).toBeLessThan(load.indexOf('items = answer.items'));
    // What the address named comes up with them, not after one more trip to the server.
    expect(load.indexOf('arrive()')).toBeLessThan(load.indexOf('session.refresh()'));
  });

  it('is photographed again when a picture of it came too early', () => {
    const script = read('../../../../scripts/ios/pictures.mjs');
    expect(script).toContain('the same picture as');
    expect(script).toContain("screen === '/shop' ? { asks: 'GET /api/v1/shop ' }");
    // And what the address named does not wait for the shelves to be asked for twice.
    expect(shop).toMatch(/\.task\(id: player\?\.card\?\.handle\) \{[^}]*arrive\(\)\s*await load\(\)/);
  });
});
