// A how-to (docs/FRONTEND.md §9b-2): what its cards say, whose numbers they are, and when it opens.
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bus, quick, squirrels, type blackout, type daily, type drops, type platform, type valentine, type vote } from '@quad/core';

let data: platform.StreakResponse | undefined;
const asked: (string | null)[] = [];
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    asked.push(path);
    return { data: path === null ? undefined : data, error: '', status: 200, reload: () => undefined };
  },
}));
const { How, HowSheet, howSeen, markHowSeen, opensUnasked } = await import('./howto');
const { TOPICS, crewCards, inviteCards, marketCards, streakCards } = await import('./howto-topics');
const { GAME_TOPICS, blackoutCards, bracketCards, busCards, dailyCards, huntCards, rpsCards, squirrelsCards, valentineCards } = await import('./game-topics');
type Cards = ReturnType<typeof streakCards>;

const BASE: platform.StreakResponse = {
  current: 3,
  best: 3,
  freezes: 1,
  maxFreezes: 2,
  freezePrice: 200,
  freezeEvery: 7,
  playedToday: true,
  freezesNeeded: 0,
  comebackDue: false,
  comebackTickets: 150,
  comebackAfterDays: 7,
  comebackCooldownDays: 30,
  day: '2026-12-06',
  endsAt: '2099-12-07T05:00:00.000Z',
  timeZone: 'America/New_York',
  dailies: [
    { id: '2026-12-06:1', label: 'Play any Afterclass game', goal: 1, progress: 1, tickets: 15, done: true },
    { id: '2026-12-06:10', label: 'Score 10 points today on any game', goal: 10, progress: 4, tickets: 30, done: false },
  ],
  rules: [],
  freezeRule: '',
};

const words = (cards: Cards): string => cards.map((c) => `${c.word} | ${c.line} | ${c.sub ?? ''}`).join('\n');
const said = (s: platform.StreakResponse): string => words(streakCards(s));
const drawn = (cards: Cards, id: string): string => renderToStaticMarkup(<>{cards.find((c) => c.id === id)?.scene}</>);

/** A how-to is read at a glance: a word on a poster, a line a thumb can cover, small print no longer than a line, and a picture. */
function readsAtAGlance(cards: Cards): void {
  for (const card of cards) {
    expect(card.word.length, card.id).toBeGreaterThan(0);
    expect(card.word.length, card.word).toBeLessThanOrEqual(8);
    expect(card.line.length, card.id).toBeGreaterThan(0);
    expect(card.line.length, card.line).toBeLessThanOrEqual(52);
    expect((card.sub ?? '').length, card.sub).toBeLessThanOrEqual(48);
    expect(renderToStaticMarkup(<>{card.scene}</>)).toContain('<svg');
  }
}

const INVITES: platform.InvitesResponse = {
  links: { platform: 'https://afterclass.test/r/ABC', game: 'https://afterclass.test/r/ABC/quad' },
  lifetime: { qualified: 0, waiting: 0, perFriend: 200, welcome: 100 },
  milestones: [],
  game: { gameId: 'quad', name: 'Quad', open: true, have: 0, waiting: 0, goal: 3, unlocked: false, reward: { tickets: 150, label: 'a quicker brush' } },
  friends: [],
};

const CREWS: platform.GuildsResponse = { invites: [], guilds: [], createCost: 100, scoring: { top: 10, memberCap: 200 } };

const MARKET: platform.MarketResponse = {
  rules: { feeBps: 1000, minPrice: 10, maxPrice: 10_000, listsPerDay: 5, buysPerDay: 10, coolingDays: 7 },
  today: { listed: 0, bought: 0 },
  coolingUntil: null,
  books: [],
  sellable: [],
  listings: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  asked.length = 0;
  data = undefined;
});

describe('the streak how-to', () => {
  it('is five cards, one for each rule, each with a word, a line and a picture', () => {
    const cards = streakCards(BASE);
    expect(cards.map((c) => c.id)).toEqual(['streak', 'freeze', 'held', 'dailies', 'back']);
    readsAtAGlance(cards);
  });

  it('says that a freeze is spent by itself, and what happens without one', () => {
    const text = said(BASE);
    expect(text).toContain('a freeze covers it, by itself');
    expect(text).toContain('Miss more than you hold and it starts over.');
    expect(text).toContain('Never money.');
  });

  it('takes every number from the server', () => {
    const text = said(BASE);
    expect(text).toContain('×2');
    expect(text).toContain('Hold up to 2. Earn one every 7 days of streak.');
    expect(text).toContain('Or 200 tickets in the shop.');
    expect(text).toContain('Away 7 days or more? First play back pays 150.');
    expect(text).toContain('at most every 30 days.');

    const other = said({ ...BASE, maxFreezes: 3, freezeEvery: 5, freezePrice: 1250, comebackAfterDays: 10, comebackTickets: 90, comebackCooldownDays: 1 });
    expect(other).toContain('×3');
    expect(other).toContain('Hold up to 3. Earn one every 5 days of streak.');
    expect(other).toContain('Or 1,250 tickets in the shop.');
    expect(other).toContain('Away 10 days or more? First play back pays 90.');
    expect(other).toContain('at most every day.');
    // Nothing of the first table is left on the page.
    for (const stale of ['200', '150', '30 days', 'every 7']) expect(other).not.toContain(stale);
  });

  it('draws as many freezes as can be held, and the payout the server named', () => {
    const cards = streakCards({ ...BASE, maxFreezes: 3, comebackTickets: 90 });
    const held = renderToStaticMarkup(<>{cards.find((c) => c.id === 'held')?.scene}</>);
    expect([...held.matchAll(/class="ht-a-drop"/g)]).toHaveLength(3);
    expect(renderToStaticMarkup(<>{cards.find((c) => c.id === 'back')?.scene}</>)).toContain('+90');
  });
});

describe('the invites how-to', () => {
  it('says what counts, what each side is paid and what is never asked, in four cards', () => {
    const cards = inviteCards(INVITES);
    expect(cards.map((c) => c.id)).toEqual(['link', 'seats', 'both', 'private']);
    readsAtAGlance(cards);
    const text = words(cards);
    expect(text).toContain('A friend counts once they play.');
    expect(text).toContain('New to Afterclass or not.');
    expect(text).toContain('We never see your contacts.');
    expect(text).toContain('Nothing in any game is locked behind sharing.');
  });

  it("takes the seats and the tickets from the server, in the words and in the pictures", () => {
    const cards = inviteCards({ ...INVITES, lifetime: { ...INVITES.lifetime, perFriend: 1250, welcome: 75 }, game: { ...INVITES.game!, goal: 5, reward: { tickets: 900, label: 'x' } } });
    readsAtAGlance(cards);
    const text = words(cards);
    expect(text).toContain('5 friends play Quad, you get 900 tickets.');
    expect(text).toContain('1,250 for you, 75 for them.');
    for (const stale of ['200', '150', '100']) expect(text).not.toContain(stale);
    expect(drawn(cards, 'both')).toContain('+1,250');
    expect(drawn(cards, 'both')).toContain('+75');
    expect([...drawn(cards, 'seats').matchAll(/class="ht-a-pop"/g)]).toHaveLength(1 + 5); // the bubble, and a friend a seat
  });

  it('leaves the seats out when no game runs invites', () => {
    const { links, lifetime, milestones, friends } = INVITES;
    expect(inviteCards({ links, lifetime, milestones, friends }).map((c) => c.id)).toEqual(['link', 'both', 'private']);
  });
});

describe('the crews how-to', () => {
  it('says how a week is counted, how to be found and what starting one takes, in four cards', () => {
    const cards = crewCards(CREWS);
    expect(cards.map((c) => c.id)).toEqual(['crew', 'week', 'found', 'start']);
    readsAtAGlance(cards);
    const text = words(cards);
    expect(text).toContain('The best 10 count, 200 points each at most.');
    expect(text).toContain('Matched on days and games played, nothing else.');
    expect(text).toContain('Or start your own for 100 tickets.');
  });

  it('follows the reward table, down to a crew that costs nothing', () => {
    const cards = crewCards({ ...CREWS, createCost: 0, scoring: { top: 4, memberCap: 1500 } });
    readsAtAGlance(cards);
    expect(words(cards)).toContain('The best 4 count, 1,500 points each at most.');
    expect(words(cards)).toContain('It is free.');
    // One bar for each member who counts, and no price drawn where there is none.
    expect([...drawn(cards, 'week').matchAll(/class="ht-a-rise"/g)]).toHaveLength(1 + 4); // the newcomer, and a bar a member
    expect(drawn(cards, 'start')).not.toContain('fd-art-num');
    expect(drawn(crewCards(CREWS), 'start')).toContain('100');
  });
});

describe('the market how-to', () => {
  it('says what is traded, what the house keeps, what listing does and that no money is in it, in four cards', () => {
    const cards = marketCards(MARKET);
    expect(cards.map((c) => c.id)).toEqual(['market', 'fee', 'listed', 'cash']);
    readsAtAGlance(cards);
    const text = words(cards);
    expect(text).toContain('The house keeps 10% of each sale.');
    expect(text).toContain('Sell at 10,000 and 9,000 is yours.');
    expect(text).toContain('You cannot wear it while it is listed.');
    expect(text).toContain('Tickets cannot be cashed out.');
    expect(text).toContain('They are not sold on their own either.');
  });

  it('tears the true share off the ticket, whatever the fee', () => {
    const width = (bps: number): number => {
      const scene = drawn(marketCards({ ...MARKET, rules: { ...MARKET.rules, feeBps: bps } }), 'fee');
      return Number(/<g class="ht-a-drop"[^>]*><rect x="[^"]+" y="16" width="([\d.]+)"/.exec(scene)?.[1]);
    };
    expect(width(2500)).toBeCloseTo(width(1000) * 2.5, 5);
    expect(words(marketCards({ ...MARKET, rules: { ...MARKET.rules, feeBps: 250 } }))).toContain('The house keeps 2.5% of each sale.');
  });
});

const DAILY = { status: 'ready', prompts: 5, seconds: 10, guest: false, pays: { play: 20, scoreMax: 40 } } as daily.DailyState;
const HANDS = { open: true, left: 5 } as quick.QuickHome;
const NIGHTS = { state: 'on', nights: 4, sides: [1, 2, 3, 4] } as unknown as blackout.BlackoutView;
const HUNT = { signedIn: true, season: { hunt: true, state: 'live', spots: [1, 2, 3, 4, 5], bonus: { item: { name: 'Finder', art: { type: 'title', text: 'Finder' } } } } } as unknown as drops.SeasonResponse;
const FIELD = { state: 'voting', entries: Array.from({ length: 16 }, () => ({})) } as unknown as vote.BracketView;
const HEARTS = { phase: 'open', standing: 'player', season: { revealAt: '2027-02-14T15:00:00.000Z' } } as valentine.ValentineView;
const GAMES: readonly (readonly [keyof typeof GAME_TOPICS, Cards])[] = [
  ['daily', dailyCards(DAILY)],
  ['rps', rpsCards()],
  ['squirrels', squirrelsCards()],
  ['bus', busCards()],
  ['blackout', blackoutCards(NIGHTS)],
  ['hunt', huntCards(HUNT)],
  ['bracket', bracketCards(FIELD)],
  ['valentine', valentineCards(HEARTS)],
];

describe("a game's own first cards", () => {
  it('are there for every game that has them', () => {
    expect(GAMES.map(([id]) => id)).toEqual(Object.keys(GAME_TOPICS));
  });

  it.each(GAMES)('%s: three, read at a glance, with the reader in every picture', (_, cards) => {
    expect(cards).toHaveLength(3);
    readsAtAGlance(cards);
    // Two wide letters more and the poster word breaks over two lines on a small phone.
    for (const card of cards) expect(card.word.length, card.word).toBeLessThanOrEqual(6);
  });

  it.each(GAMES)('%s: what is pressed stands out from the ink around it, a card set at night too', (_, cards) => {
    const light = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const apart = (a: string, b: string): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    for (const card of cards) {
      const set = card.light as Record<string, string | undefined>;
      const key = set['--ht-lamp'] ?? set['--room'] ?? '';
      expect(apart(key, '#0b0d1c'), `${card.id}: the key on the counter`).toBeGreaterThanOrEqual(3);
      expect(apart(key, set['--ht-lamp-ink'] ?? set['--room-ink'] ?? ''), `${card.id}: the word on the key`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('take their numbers from the server, or from the rules it plays by', () => {
    const text = words(dailyCards({ ...DAILY, prompts: 7, seconds: 12, pays: { play: 1250, scoreMax: 60 } }));
    expect(text).toContain('7 prompts, 12 seconds each.');
    expect(text).toContain('1,250 tickets now, up to 60 more then.');
    expect(drawn(dailyCards({ ...DAILY, pays: { ...DAILY.pays, play: 1250 } }), 'once')).toContain('+1,250');
    expect(words(rpsCards())).toContain(`Pick ${quick.HAND} throws`);
    expect(words(squirrelsCards())).toContain(`You each start with ${squirrels.FRIES}.`);
    expect(words(squirrelsCards())).toContain(`Still going at ${squirrels.REGULATION_MS / 1000} seconds?`);
    expect(words(busCards())).toContain(`Your professor is ${bus.PTS.prof}. Crutches cost you ${-bus.PTS.crutches}.`);
    expect(words(busCards())).toContain(`There are ${bus.LINE.length} on the way home.`);
    expect(words(blackoutCards({ ...NIGHTS, nights: 6 }))).toContain('6 nights.');
    expect(words(huntCards(HUNT))).toContain('5 spots around campus.');
    expect(words(bracketCards(FIELD))).toContain('16 things on campus.');
    expect(words(valentineCards(HEARTS))).toContain('February 14.');
  });

  it('promise a guest no tickets, only a way to keep the score', () => {
    const text = words(dailyCards({ ...DAILY, guest: true }));
    expect(text).toContain('Sign in today to keep yours.');
    expect(text).not.toContain('tickets');
  });

  it('open by themselves only while there is something in the game to do', () => {
    expect(GAME_TOPICS.daily.due(DAILY)).toBe(true);
    for (const status of ['playing', 'done', 'closed'] as const) expect(GAME_TOPICS.daily.due({ ...DAILY, status })).toBe(false);
    expect(GAME_TOPICS.rps.due(HANDS)).toBe(true);
    expect(GAME_TOPICS.rps.due({ ...HANDS, left: 0 })).toBe(false);
    expect(GAME_TOPICS.blackout.due(NIGHTS)).toBe(true);
    expect(GAME_TOPICS.blackout.due({ ...NIGHTS, state: 'over' })).toBe(false);
    expect(GAME_TOPICS.hunt.due(HUNT)).toBe(true);
    expect(GAME_TOPICS.hunt.due({ ...HUNT, season: null })).toBe(false);
    expect(GAME_TOPICS.bracket.due(FIELD)).toBe(true);
    expect(GAME_TOPICS.bracket.due({ ...FIELD, state: 'done' })).toBe(false);
    expect(GAME_TOPICS.valentine.due(HEARTS)).toBe(true);
    expect(GAME_TOPICS.valentine.due({ ...HEARTS, phase: 'waiting' } as unknown as valentine.ValentineView)).toBe(false);
  });

  it('end on "Play" where the key starts the game, and on "Got it" everywhere else', () => {
    const last = (props: { last?: string }): string | undefined => [...renderToStaticMarkup(<HowSheet title="x" cards={rpsCards()} onClose={() => undefined} {...props} />).matchAll(/class="fd-key"[^>]*>([^<]+)</g)].at(-1)?.[1];
    expect(last({})).toBe('Got it');
    expect(last({ last: 'Play' })).toBe('Play');
  });

  it("wait behind the key for somebody with no account: a friend's link opens the game", async () => {
    const { firstTime } = await import('./daily');
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: () => undefined } });
    expect(firstTime({ card: {} })).toBe(true); // a player: the cards come before the clock
    expect(firstTime(null)).toBe(false);
    vi.stubGlobal('window', { localStorage: { getItem: () => '1', setItem: () => undefined } });
    expect(firstTime({ card: {} })).toBe(false);
  });
});

describe('every how-to', () => {
  it('opens unasked only when its subject matters', () => {
    const card = { handle: 'nightbus' } as platform.PlayerCard;
    expect(TOPICS.invite.due(INVITES)).toBe(false);
    expect(TOPICS.invite.due({ ...INVITES, friends: [{ card } as platform.InvitedFriend] })).toBe(true);
    expect(TOPICS.crew.due(CREWS)).toBe(false);
    expect(TOPICS.crew.due({ ...CREWS, mine: { slug: 'owls' } as NonNullable<platform.GuildsResponse['mine']> })).toBe(true);
    expect(TOPICS.market.due(MARKET)).toBe(false);
    expect(TOPICS.market.due({ ...MARKET, sellable: [{} as platform.MarketItemView] })).toBe(true);
    expect(TOPICS.market.due({ ...MARKET, books: [{} as platform.MarketBook] })).toBe(true);
  });

  it('is on the list the browser suites mark seen, by the same name and version', async () => {
    // @ts-expect-error a plain script, shared with the suites
    const { HOW_TOS } = (await import('../../../../scripts/how-tos.mjs')) as { HOW_TOS: ReadonlyArray<{ id: string; version: number; title: string }> };
    const row = ({ id, version, title }: { id: string; version: number; title: string }) => `${id} ${version} ${title}`;
    // A game taught in a practice round (first-play.ts) has no cards, and its "?" says "How to play".
    const lessons = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('-lesson.ts'));
    const taught = await Promise.all(lessons.map(async (f) => ((await import(`./${f.slice(0, -3)}.ts`)) as { LESSON: { game: string; version: number } }).LESSON));
    const all = [...Object.entries(TOPICS).map(([id, { version, title }]) => ({ id, version, title })), ...taught.map(({ game, version }) => ({ id: game, version, title: 'How to play' }))];
    expect(HOW_TOS.map(row).sort()).toEqual(all.map(row).sort());
  });

  it('is named in the owning doc', () => {
    const doc = readFileSync(new URL('../../../../docs/FRONTEND.md', import.meta.url), 'utf8');
    const rows = [...doc.matchAll(/^\| `([a-z]+)` \| .* \| `GET \/api\/v1\/([a-z/]+)`/gm)].map(([, id, path]) => `${id} /api/v1/${path}`);
    expect(rows).toEqual(expect.arrayContaining(Object.entries(TOPICS).map(([id, { path }]) => `${id} ${path}`)));
  });

  it('has its key on a page', () => {
    const src = new URL('../', import.meta.url);
    const pages = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    const all = pages.map((f) => readFileSync(new URL(f.replaceAll('(', '%28').replaceAll(')', '%29'), src), 'utf8')).join('\n');
    for (const id of Object.keys(TOPICS)) expect(all, id).toContain(`<How id="${id}"`);
  });
});

describe('the rooms whose rules are a how-to', () => {
  // The paragraphs these cards replaced. A rule printed on the page again is a wall of words again.
  it.each([
    ['../platform/invite.tsx', ['A friend counts when they', 'lifetime track when they are new', 'Sharing is up to you']],
    ['../app/(platform)/guilds/page.tsx', ['each one capped', 'We match on the days']],
    ['../app/(platform)/market/page.tsx', ['The house keeps', 'cannot be cashed out', 'Prices from']],
    ['../platform/streak.tsx', ['used automatically on your next play', 'A long streak earns them']],
  ])('%s does not print them', (file, gone) => {
    const page = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const line of gone) expect(page).not.toContain(line);
  });
});

describe('the sheet a how-to opens', () => {
  it('is read left to right, one card to a screen', () => {
    // The feed's cards stack; these stand side by side. The browser suite measures it, this says it early.
    const css = readFileSync(new URL('./howto.css', import.meta.url), 'utf8');
    const row = /\n\.ht-row \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(row).toContain('display: flex;');
    expect(row).toContain('overflow: auto hidden;');
    expect(row).toContain('scroll-snap-type: x mandatory;');
    expect(css).toMatch(/\n\.ht-row > \.fd-card \{[^}]*flex: 0 0 100%;/);
  });

  it('has a way on at every card, a way out at every card, and ends on "Got it"', () => {
    const html = renderToStaticMarkup(<HowSheet title="How streaks work" cards={streakCards(BASE)} onClose={() => undefined} />);
    expect(html).toContain('<dialog class="ht" aria-label="How streaks work"');
    expect([...html.matchAll(/class="fd-key"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['Next', 'Next', 'Next', 'Next', 'Got it']);
    expect(html).toContain('class="ht-close" aria-label="Close"');
    expect([...html.matchAll(/<h2 class="fd-line">/g)]).toHaveLength(5);
    // Every card but the first can go back one, at the thumb.
    expect([...html.matchAll(/class="ht-back" aria-label="Back"/g)]).toHaveLength(4);
    // Where you are is drawn on every card.
    expect([...html.matchAll(/class="ht-pips"/g)]).toHaveLength(5);
  });
});

describe('the "?" key', () => {
  it('is named for what it explains and waits for the numbers', () => {
    const waiting = renderToStaticMarkup(<How id="streak" />);
    expect(waiting).toContain('aria-label="How streaks work"');
    expect(waiting).toContain('disabled=""');
    expect(waiting).not.toContain('<dialog');
    expect(asked).toEqual(['/api/v1/streak']);
  });

  it('loads nothing itself when the page hands it the numbers', () => {
    const ready = renderToStaticMarkup(<How id="streak" data={BASE} />);
    expect(ready).not.toContain('disabled');
    expect(asked).toEqual([null]);
    // Closed until it is pressed or due: the sheet is not in the page.
    expect(ready).not.toContain('<dialog');
  });
});

describe('opening unasked', () => {
  const due = (s: platform.StreakResponse): boolean => s.current > 0 || s.freezes > 0;

  it('waits until there is a streak to keep or a freeze to spend', () => {
    expect(opensUnasked({ due }, { ...BASE, current: 0, freezes: 0 }, false)).toBe(false);
    expect(opensUnasked({ due }, { ...BASE, current: 1, freezes: 0 }, false)).toBe(true);
    expect(opensUnasked({ due }, { ...BASE, current: 0, freezes: 1 }, false)).toBe(true);
  });

  it('opens once: not when seen, not when seeing cannot be remembered, not before the numbers', () => {
    expect(opensUnasked({ due }, BASE, true)).toBe(false);
    expect(opensUnasked({ due }, BASE, null)).toBe(false);
    expect(opensUnasked({ due }, undefined, false)).toBe(false);
    expect(opensUnasked({ due }, null, false)).toBe(false);
  });

  it('is remembered by the browser, per how-to and version', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    expect(howSeen('streak')).toBe(false);
    markHowSeen('streak');
    expect(howSeen('streak')).toBe(true);
    expect([...kept.keys()]).toEqual(['ac.how.streak.1']);
  });

  it('cannot say when storage is switched off', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('denied');
      },
    });
    expect(howSeen('streak')).toBeNull();
    expect(() => markHowSeen('streak')).not.toThrow();
  });
});
