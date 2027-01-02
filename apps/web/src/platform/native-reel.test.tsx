// The feed as the iPhone app is sent it (packages/core/src/feed/reel.ts), held to the feed the site
// draws: for every kind of card the word, the line, the small line, the key and where it leads, the
// tag and the players named are the ones on the page, and the scene is a drawing the app has. The
// same cards are written to apps/ios/Checks/reel.json, which the app's own check reads with the app's
// own code: a field renamed on either side fails there.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { feed, moments, squirrels, turns, rounds as rules, type art, type platform, type quick } from '@quad/core';
import { drawnHall, litPanes, type Drawn } from './blackout-hall';
import halls from './blackout-halls.json';
import { GAMES, titleOf } from '@quad/config';
import { gameCover } from './game-cover';
import { IN_APP, SOUNDS } from './feed-juice';
import { AUTO_MS, MARKS, isMark, lastMark, nextMark } from './feed-run';
import { News, Said, Settled, Today, Week } from './feed';
import { mixCard } from './feed-mix';
import { Sponsored, wordSpan } from './feed-sponsor';
import { Standing, Stored } from './feed-stored';
import { ROOMS } from './rooms';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/feed' }));

const NOW = Date.parse('2027-01-20T15:00:00.000Z');
const QUAD = 'https://quad.example.test';
// The site tells an event on the reader's own clock and the app on the campus's: here they are one.
const ctx: feed.FaceContext = { now: NOW, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, quadUrl: QUAD };
const week: feed.ReelWeek = { id: 'quad', name: 'Quad', tagline: 'One canvas. The whole campus.', url: QUAD, endsAt: '2027-01-24T04:59:00.000Z' };

const who = (handle: string): platform.PlayerCard => ({ handle });
const [ana, ben, cat, dee] = [who('ana'), who('ben'), who('cat'), who('dee')];
const cup: art.ItemArt = { type: 'pixels', palette: ['#ff7a1a'], rows: ['0'] };
const guild: platform.GuildSummary = { slug: 'night-owls', name: 'Night Owls', emblem: { shape: 'shield', fg: '#f7f4ea', bg: '#0fa697', pattern: 'stripes' }, visibility: 'open', members: 9, capacity: 12, weekScore: 1240 };
const day = { day: '2027-01-19', yesterday: true };
const older = { day: '2027-01-17', yesterday: false };
const at = '2027-01-20T12:00:00.000Z';

const today = (over: Partial<feed.TodayCard> = {}): feed.TodayCard => ({ id: 'today', kind: 'today', daily: 'open', streak: 4, result: null, ...over });
const settled = (over: Partial<feed.SettledCard> = {}): feed.SettledCard => ({ id: 'settled:1', kind: 'settled', ...day, score: 312, points: [92, 71, 45, 104, 0], players: 214, rank: 12, topPercent: 6, rare: { answer: 'Fat Sandwich', count: 3 }, friends: { beat: 2, of: 3 }, ...over });
const said = (over: Partial<feed.SaidCard> = {}): feed.SaidCard => ({ id: 'said:1', kind: 'said', ...day, prompt: 'Best late night food', players: 40, split: [{ id: 'a', answer: 'Pizza', count: 21, votes: 4 }, { id: 'b', answer: 'Wings', count: 12, votes: 0 }], more: 2, mine: null, ...over });

const side = (zone: string, name: string, players: number, lit: number): feed.BlackoutCard['sides'][number] => ({ zone, name, players, halls: [{ art: zone, windows: drawnHall(zone)?.windows.length ?? 0, lit }] });
const night = (over: Partial<feed.BlackoutCard> = {}): feed.BlackoutCard => ({ id: 'blackout:1', kind: 'blackout', over: false, night: 2, day: '2027-02-02', sides: [side('busch', 'Busch', 38, 38), side('livi', 'Livingston', 21, 21)], winners: [], ...over });

const TODAY = [today(), today({ streak: 0 }), today({ daily: 'off' }), today({ daily: 'off', streak: 0 }), today({ daily: 'done', result: { score: 312, points: [92, 71, 45, 104, 0] } })];
const STORED: feed.StoredCard[] = [
  settled(), settled({ id: 'settled:2', rare: null }), settled({ id: 'settled:3', rare: null, friends: null, rank: null, topPercent: null }), settled({ id: 'settled:4', ...older, friends: null }),
  { id: 'territory:1', kind: 'territory', cells: 7, painters: 2, where: 'top-left' }, { id: 'territory:2', kind: 'territory', cells: 1, painters: 1, where: 'middle' },
  { id: 'held:1', kind: 'held', game: 'daily', type: 'beat', facts: { score: 312 }, play: {}, tried: 4, beat: 1, people: [ben] },
  { id: 'held:2', kind: 'held', game: 'quick', type: 'ghost', facts: { streak: 4 }, play: {}, tried: 2, beat: 0, people: [] },
  { id: 'tried:1', kind: 'tried', game: 'daily', type: 'beat', owner: ben, facts: { score: 312 }, play: {}, outcome: 'beat' },
  { id: 'tried:2', kind: 'tried', game: 'quad', type: 'turf', owner: ben, facts: { held: 1204 }, play: { part: 'bottom-right' }, outcome: 'missed' },
  { id: 'tried:3', kind: 'tried', game: 'daily', type: 'beat', owner: ben, facts: { score: 312 }, play: {}, outcome: 'level' },
  { id: 'added:1', kind: 'added', ...older, prompt: 'A dining hall', answer: 'Brower', points: 88 },
  { id: 'stamped:1', kind: 'stamped', count: 6, people: [ana, ben], stamps: ['star', 'heart', 'bolt', 'crown', 'flame'] },
  { id: 'stamped:2', kind: 'stamped', count: 1, people: [ana], stamps: ['snow'] },
  { id: 'standing:1', kind: 'standing', gameId: 'rps', guild, rank: 2, of: 7 },
  { id: 'wrapped:1', kind: 'wrapped', term: 'Spring 2027', first: { kind: 'days', n: 41 } }, { id: 'wrapped:2', kind: 'wrapped', term: 'Spring 2027', first: { kind: 'days', n: 1204 } }, { id: 'wrapped:3', kind: 'wrapped', term: 'Spring 2027', first: { kind: 'days', n: 41204 } },
  { id: 'shared:1', kind: 'shared', ...day, answer: 'Brower', people: [ana], count: 1 }, { id: 'shared:2', kind: 'shared', ...older, answer: 'Brower', people: [ana, ben, cat], count: 9 },
  said(), said({ id: 'said:2', ...older, mine: 'b' }),
  { id: 'result:1', kind: 'result', game: 'quad', term: '2027-01-18', placements: 48_211, players: 214, top: { player: dee, placed: 1204 }, at }, { id: 'result:2', kind: 'result', game: 'quad', term: '2027-01-18', placements: 1, players: 1, top: null, at },
  { id: 'hunt:1', kind: 'hunt', result: { settledAt: at, finders: 4, finds: 9, fullSets: 1, topCrew: null } },
  night(), night({ id: 'blackout:2', sides: [side('busch', 'Busch', 0, 0), side('livi', 'Livingston', 0, 0)] }), night({ id: 'blackout:3', sides: [side('busch', 'Busch', 9, 9), side('livi', 'Livingston', 9, 9)] }),
  night({ id: 'blackout:4', over: true, winners: ['livi'] }),
  { id: 'bracket:1', kind: 'bracket', title: 'Best spot on campus', winner: 'The Yard', votes: 1204, voters: 310 },
  { id: 'roomweek:1', kind: 'roomweek', week: '2027-01-18', owner: ana, mine: false }, { id: 'roomweek:2', kind: 'roomweek', week: '2027-01-18', owner: ana, mine: true },
  { id: 'event:1', kind: 'event', slug: 'finals-cup', title: 'Finals Cup', startsAt: '2027-01-22T23:00:00.000Z', open: true }, { id: 'event:2', kind: 'event', slug: 'finals-cup', title: 'Finals Cup', startsAt: '2027-01-22T23:00:00.000Z', open: false },
  { id: 'club:1', kind: 'club', title: 'Dumpling night', place: 'The courtyard', startsAt: '2027-01-22T04:59:00.000Z', club: 'Night Owls', day: 'today', zone: 'America/New_York' }, { id: 'club:2', kind: 'club', title: 'Open mic, bring a friend', place: 'Student center, room 120', startsAt: '2027-01-22T23:30:00.000Z', club: 'Night Owls', day: 'tomorrow', zone: 'America/New_York' },
  { id: 'note:1', kind: 'note', line: 'Quad is back on Monday.', href: '/arcade', at }, { id: 'note:2', kind: 'note', line: 'Quad is back on Monday.', href: null, at },
];
const NEWS: feed.NewsCard[] = [
  { id: 'daily:1', at, closeness: 'friend', kind: 'daily.finished', day: '2027-01-20', people: [ana, ben, cat], count: 48 },
  { id: 'daily:2', at, closeness: 'campus', kind: 'daily.finished', day: '2027-01-20', people: [ana], count: 1 },
  { id: 'drop:1', at, closeness: 'campus', kind: 'drop.claimed', drop: { name: 'Golden Fry', item: { name: 'Golden Fry', art: cup } }, people: [ana, ben, cat], count: 5 },
  { id: 'drop:2', at, closeness: 'campus', kind: 'drop.claimed', drop: { name: 'Golden Fry', item: null }, people: [ana], count: 1 },
  { id: 'rps:1', at, closeness: 'you', kind: 'knockout.rps', winner: ana, loser: ben, round: 3 },
  { id: 'quick:1', at, closeness: 'you', kind: 'quick.won', day: '2027-01-20', people: [ana, ben], count: 2, matches: 3, you: { won: 2, lost: 1 } },
  { id: 'quick:2', at, closeness: 'campus', kind: 'quick.won', day: '2027-01-20', people: [ana, ben], count: 12, matches: 14, you: null },
];
const ad: feed.SponsoredCard = { id: 'ad:1', kind: 'sponsor', spot: 0, sponsor: 'Corner Slice', look: { kind: 'pizza', color: '#e5484d', logo: '/sponsors/corner.png' }, text: 'Two slices and a drink', image: null, href: '/api/v1/slots/go/p1', coupon: { placementId: 'p1', offer: '20% off a pie' }, drop: { name: 'Golden Slice', place: 'the counter', item: { name: 'Golden Slice', art: cup } } };
const plain: feed.SponsoredCard = { ...ad, id: 'ad:2', look: { kind: 'shop', color: '#4d8dff', logo: null }, image: '/sponsors/one.png', coupon: null, drop: null };
const moment = (id: string, over: Partial<feed.MomentMixCard>): feed.MomentMixCard => ({ id, slot: 1, kind: 'moment', moment: `${id}-moment`, game: 'daily', type: 'beat', owner: ben, facts: { score: 312 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {}, ...over });
const STEPS: ReadonlyArray<readonly [string, turns.Turn]> = [
  ['bus', { kind: 'today' }], ['bus', { kind: 'save', item: 'shoes', level: 1, more: 12 }], ['exam', { kind: 'buy', item: 'year', level: 0 }], ['sandwich', { kind: 'cook', rung: 2, special: 'No cheese' }],
  ['deadline', { kind: 'night', night: 1, done: 2, of: 5 }], ['squirrels', { kind: 'twist', twist: squirrels.twistOn(20_000), ends: '2027-03-01T05:00:00.000Z' }],
  ['ground', { kind: 'camp', day: 4, waited: true }], ['ground', { kind: 'rest', days: 9 }], ['list', { kind: 'new' }], ['party', { kind: 'plain' }],
];
const OFFERS: readonly rules.RoundOffer[] = rules.ROUND_GAMES.map((game) => ({ game, name: titleOf(game, true) }));
const MIX: Exclude<feed.MixCard, feed.SponsorMixCard>[] = [
  { id: 'm1', slot: 0, kind: 'pixel' },
  { id: 'm2', slot: 1, kind: 'board', board: { id: 'quad.placed', name: 'Quad this week', unit: 'pixels' }, rank: 14, score: 90, gap: 3, ahead: false, other: ben },
  { id: 'm3', slot: 2, kind: 'board', board: { id: 'quad.placed', name: 'Quad this week', unit: 'pixels' }, rank: 1, score: 90, gap: 1, ahead: true, other: ben },
  { id: 'm3a', slot: 2, kind: 'board', board: { id: 'exam.best', name: 'Eyes Down this week', unit: 'answers' }, rank: 5, score: 40, gap: 2, ahead: false, other: ben },
  { id: 'm4', slot: 3, kind: 'earlier', news: NEWS[0] as feed.NewsCard },
  { id: 'm5', slot: 4, kind: 'crew', guild },
  { id: 'm6', slot: 5, kind: 'event', event: { id: 'event:1', kind: 'event', slug: 'finals-cup', title: 'Finals Cup', startsAt: '2027-01-22T23:00:00.000Z', open: true } },
  { id: 'm7', slot: 6, kind: 'match', left: 3 }, { id: 'm8', slot: 7, kind: 'match', left: 1 },
  { id: 'm9', slot: 8, kind: 'said', said: said() },
  { id: 'm10', slot: 9, kind: 'call', day: '2027-01-12', prompt: 'Best late night food', players: 40, sides: [{ id: 'a', answer: 'Pizza', count: 74 }, { id: 'b', answer: 'Wings', count: 12 }] },
  { id: 'm11', slot: 10, kind: 'hint', drop: { name: 'Golden Fry', hint: 'Where the trucks used to park' } },
  { id: 'm12', slot: 11, kind: 'room', owner: ana, lit: true }, { id: 'm13', slot: 12, kind: 'room', owner: ana, lit: false },
  moment('m14', {}), moment('m15', { game: 'quick', type: 'ghost', facts: { streak: 4 }, hook: { kind: 'streak', n: 4 } }),
  moment('m16', { game: 'rps', type: 'replay', facts: {}, play: { mine: 0, theirs: 1, throws: 4 }, hook: { kind: 'comeback', behind: 1 } }),
  moment('m17', { game: 'quad', type: 'turf', facts: { held: 1204 }, play: { part: 'top' }, tally: { tried: 5, beat: 2 } }),
  moment('m20', { game: 'ground', facts: { score: 120 }, play: { how: 'together', computer: false } }), moment('m21', { game: 'ground', facts: { score: 41 }, play: { how: 'robbed', computer: false } }),
  moment('m18', { game: 'squirrels', facts: { score: 14 }, play: { computer: true } }), moment('m19', { game: 'squirrels', facts: { score: 1 }, relation: null }),
  moment('m19a', { game: 'list', facts: { score: 1000, tries: 1 }, play: { house: 'theta-nu-couch', name: 'Theta Nu Couch', in: true, spot: 4, tries: 1, item: 'pizza' } }),
  moment('m19b', { game: 'list', facts: { score: 300 }, play: { house: 'theta-nu-couch', name: 'Theta Nu Couch', in: false, spot: 3, tries: 11 } }),
  // A game played in the card, and one somebody left to be beaten.
  ...OFFERS.map((offer, i): feed.RoundMixCard => ({ id: `r${i}`, slot: 40 + i, kind: 'round', ...offer })),
  ...rules.ROUND_GAMES.map((game, i) => moment(`r${i}a`, { game, type: 'ghost', facts: { score: 24 + i }, tally: { tried: i, beat: 0 } })),
  // Every game's own card, each with a next step of its own.
  ...STEPS.map(([game, turn], i): feed.GameMixCard => {
    const g = GAMES.find((x) => x.id === game) as (typeof GAMES)[number];
    const step: turns.GameTurn = { game, name: titleOf(game, true), tagline: g.tagline, path: g.path as string, turn };
    return { id: `g${i}`, slot: 20 + i, kind: 'game', ...step, words: turns.wordsOf(step, 'America/New_York') };
  }),
];

/** What a card on the page says, read off its markup. */
function page(el: ReactElement | null): { word?: string; line?: string; sub?: string; key?: { label: string; href?: string; said?: string }; tag?: string; people: string[]; to?: string; room: string } {
  const html = renderToStaticMarkup(el as ReactElement).replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
  const text = (s: string): string => s.replace(/<span class="ac-sr">.*?<\/span>/gs, '').replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]*>/g, '').trim();
  const one = (cls: string): string | undefined => {
    const m = new RegExp(`<(\\w+)[^>]*class="${cls}"[^>]*>(.*?)</\\1>`, 's').exec(html);
    return m ? text(m[2] as string) : undefined;
  };
  const key = /<(a|button)[^>]*class="fd-key"[^>]*>/.exec(html)?.[0];
  const link = /<h2 class="fd-line"[^>]*><a[^>]*href="([^"]+)"/.exec(html)?.[1];
  const word = one('fd-word') ?? one('fsp-word');
  const out = {
    word, line: one('fd-line'), sub: one('fd-sub'), tag: one('fd-tag'), to: link,
    key: key ? { label: one('fd-key') as string, href: /href="([^"]+)"/.exec(key)?.[1], said: /aria-label="([^"]+)"/.exec(key)?.[1] } : undefined,
    people: [...html.matchAll(/class="fd-who" [^>]*aria-label="@([^"]+)"|aria-label="@([^"]+)"[^>]*class="fd-who"/g)].map((m) => (m[1] ?? m[2]) as string),
    room: /--room:([^;"]+)/.exec(html)?.[1] ?? '',
  };
  return JSON.parse(JSON.stringify(out)) as ReturnType<typeof page>;
}
const told = (face: feed.Face): ReturnType<typeof page> => JSON.parse(JSON.stringify({
  word: face.word, line: face.line, sub: face.sub, tag: face.tag?.text, to: face.to, key: face.key, people: face.people.map((p) => p.handle),
  room: face.color ?? (face.scene.art.startsWith('cover.') ? gameCover(face.scene.art.slice(6), '')?.color : ROOMS[face.room].color),
})) as ReturnType<typeof page>;

const drawings = JSON.parse(readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/Drawings.json', import.meta.url)), 'utf8')) as Record<string, unknown>;

/** Everything a face asks its scene to fill in has a place in the drawing. */
function fits(face: feed.Face): void {
  const { scene } = face;
  if (scene.hall) expect(drawnHall(scene.hall.art), scene.hall.art).not.toBeNull();
  if (scene.art === '') return;
  expect(Object.keys(drawings), scene.art).toContain(scene.art);
  const text = JSON.stringify(drawings[scene.art]);
  scene.people?.forEach((_, i) => expect(text, `${scene.art} seats p${i}`).toContain(`"p${i}"`));
  for (const name of Object.keys(scene.words ?? {})) expect(text, `${scene.art} says ${name}`).toContain(name);
  for (const name of Object.keys(scene.colors ?? {})) expect(text, `${scene.art} is filled with ${name}`).toContain(name);
  scene.stamps?.forEach((stamp, i) => {
    expect(text, scene.art).toContain(`"stamp${i}"`);
    expect(Object.keys(drawings)).toContain(`stamp.${stamp}`);
  });
}

const faceOf = (card: feed.FeedCard): feed.Face => {
  const { cards } = feed.reelOf({ cards: [card], since: at, until: at, hidden: false, tailor: true, rounds: [] }, null, ctx);
  expect(cards).toHaveLength(1);
  return (cards[0] as feed.ReelCard).face;
};
const drawMix = (card: feed.MixCard): ReactElement => mixCard(card, { quadUrl: QUAD, saidLine: feed.saidLine, renderNews: (news, frame) => <News card={news} now={NOW} frame={frame} />, onLess: () => undefined, onPlayed: () => undefined });
const reelMix = (cards: readonly feed.MixCard[], over: Partial<feed.FaceContext> = {}): feed.ReelMixResponse => feed.reelMixOf({ cards, next: 7, opensAt: null }, { ...ctx, ...over });

it('the page is really read', () => {
  expect(page(<Today card={today()} campus={null} />)).toEqual({ word: 'Daily', line: "Today's five are up.", sub: 'Day 4 of your streak.', tag: 'Day 4', key: { label: 'Give me five', href: '/daily' }, people: [], room: ROOMS.daily.color });
  expect(page(<News card={NEWS[0] as feed.NewsCard} now={NOW} />)).toMatchObject({ word: 'Five', people: ['ana', 'ben', 'cat'], sub: '3h' });
});

describe('a card the app is sent says what the site says', () => {
  it.each(TODAY.map((c, i) => [i, c] as const))('today %i', (_, card) => {
    expect(told(faceOf(card))).toEqual(page(<Today card={card} campus={null} />));
    fits(faceOf(card));
  });

  it.each(STORED.map((c) => [c.id, c] as const))('%s', (_, card) => {
    const el = card.kind === 'settled' ? <Settled card={card} /> : card.kind === 'said' ? <Said card={card} signedIn /> : card.kind === 'standing' ? <Standing card={card} /> : <Stored card={card} quadUrl={QUAD} />;
    expect(told(faceOf(card))).toEqual(page(el));
    fits(faceOf(card));
  });

  it.each(NEWS.map((c) => [c.id, c] as const))('%s', (_, card) => {
    const face = faceOf(card);
    expect(told(face)).toEqual(page(<News card={card} now={NOW} />));
    expect(face.you ?? false).toBe(card.closeness === 'you');
    fits(face);
  });

  it("this week's game, with the reader's crew in it", () => {
    const crew: feed.StandingCard = { id: 'standing:1', kind: 'standing', gameId: 'quad', guild, rank: 2, of: 7 };
    const { cards } = feed.reelOf({ cards: [today(), crew], since: at, until: at, hidden: false, tailor: true, rounds: [] }, week, ctx);
    // The crew stands on this week's card, and is no card of its own beside it.
    expect(cards.map((c) => c.kind)).toEqual(['today', 'week']);
    expect(told((cards[1] as feed.ReelCard).face)).toEqual(page(<Week game={week} now={NOW} crew={crew} />));
  });

  it.each([ad, plain].map((c) => [c.id, c] as const))('sponsored: %s', (_, card) => {
    const { cards: [sent] } = reelMix([{ ...card, slot: 7 }]);
    const html = renderToStaticMarkup(<Sponsored card={card} />);
    expect(sent?.face).toMatchObject({ word: card.sponsor, line: card.text });
    expect(html).toContain(card.text);
    expect(sent?.sponsor).toEqual({ name: card.sponsor, href: card.href, coupon: card.coupon });
    if (card.drop) expect(html).toContain(sent?.face.sub);
    // The shop's own logo before the picture of the placement.
    expect(html).toContain(sent?.face.scene.logo);
    expect(sent?.mix).toBeUndefined();
    fits((sent as feed.ReelCard).face);
  });

  // The cover that names the game is a drawing, which a screen reader is not told of.
  it.each(MIX.filter((c) => c.kind === 'game').map((c) => [c.game, c] as const))('the card of %s says the game to somebody who cannot see its cover', (_, card) => {
    const key = page(mixCard(card, { quadUrl: null, onLess: () => undefined } as unknown as Parameters<typeof mixCard>[1])).key;
    expect(key?.said ?? key?.label).toContain(card.name);
  });

  it('a board card opens the board it is about, on its week', () => {
    const asked = MIX.filter((c) => c.kind === 'board').map((c) => [c.board.id, feed.boardHref(c.board)]);
    expect(Object.fromEntries(asked)).toEqual({ 'quad.placed': '/scores?board=quad.placed&period=week', 'exam.best': '/scores?board=exam.best&period=week' });
  });

  it.each(MIX.map((c) => [`${c.id} ${c.kind}`, c] as const))('the mix: %s', (_, card) => {
    const { cards: [sent] } = reelMix([card]);
    const face = (sent as feed.ReelCard).face;
    const site = page(drawMix(card));
    // A card that is played has keys of its own: the throws, the call, the try.
    const round = card.kind === 'round' || (card.kind === 'moment' && feed.isRoundMoment(card));
    if (round) {
      // The picture is the key, on the site and in the app alike.
      expect(site.key).toBeUndefined();
      expect(sent?.round?.href).toBe(`/feed/round/${card.game}${card.kind === 'moment' ? `?moment=${card.moment}` : ''}`);
      expect(sent?.moment).toBeUndefined();
    } else if (card.kind === 'moment') {
      const key = moments.wordsOf(card.game, card.type)?.key;
      expect(sent?.moment).toEqual({ id: card.moment, throws: feed.throwsOf(card), key, href: feed.momentHref(card.game, QUAD) });
      if (sent?.moment?.throws === 0) expect(site.key?.label).toBe(key);
      delete site.key;
    }
    expect(told(face)).toEqual(site);
    expect(sent).toMatchObject({ id: card.id, kind: round ? 'round' : card.kind, mix: true });
    fits(face);
  });
});

describe('what is played in a card', () => {
  it('a call knows how each side would go before it is asked', () => {
    const { cards: [sent] } = reelMix(MIX.filter((c) => c.kind === 'call'));
    expect(sent?.call?.sides).toEqual([
      { id: 'a', answer: 'Pizza', count: 74, outcome: 'right', word: 'Right', line: 'Right. 74 said Pizza, 12 said Wings.' },
      { id: 'b', answer: 'Wings', count: 12, outcome: 'wrong', word: 'Miss', line: 'Not this time. 74 said Pizza, 12 said Wings.' },
    ]);
  });

  it('a match and a moment are told in the words the site uses', () => {
    const opponent = who('sam');
    const played: quick.QuickResponse = { state: 'played', mine: ['rock', 'rock', 'rock'], theirs: ['paper', 'scissors', 'scissors'], opponent, score: { outcome: 'won', mine: 2, theirs: 1 }, left: 2 };
    expect(feed.matchTold(played)).toEqual({ line: 'You beat @sam, 2 to 1', sub: '2 hands left today' });
    expect(feed.matchTold({ state: 'waiting', mine: played.mine, left: 0 })).toEqual({ line: 'Locked in. The next player meets it.', sub: "That's every hand for today" });
    expect(feed.momentTold({ game: 'quick', type: 'ghost', owner: ben }, 'beat', { tried: 5, beat: 2 })).toEqual({ line: "You ended @ben's streak.", sub: '5 players tried. 2 beat it.' });
  });

  it('a card about a game that cannot be opened from here is not sent', () => {
    const about = MIX.filter((c) => c.kind === 'pixel' || (c.kind === 'moment' && !feed.isRoundMoment(c)));
    expect(reelMix(about, { quadUrl: null }).cards.map((c) => c.id)).toEqual(['m14', 'm15', 'm16', 'm20', 'm21', 'm18', 'm19', 'm19a', 'm19b']);
  });
});

describe('the reel', () => {
  const all = (cards: readonly feed.FeedCard[], sponsored?: feed.SponsoredCard, rounds: readonly rules.RoundOffer[] = []): feed.ReelResponse => feed.reelOf({ cards, since: at, until: at, hidden: false, tailor: true, rounds, ...(sponsored ? { sponsored } : {}) }, week, ctx);

  it("reads today, the reader's own, this week's game, the campus, then the news, with the sponsored card fourth", () => {
    const { cards, tag } = all([today(), said(), settled(), NEWS[0] as feed.NewsCard], ad);
    expect(cards.map((c) => c.kind)).toEqual(['today', 'settled', 'week', 'sponsor', 'said', 'daily.finished']);
    expect(tag).toBe('Caught up');
  });

  it('opens on a game and has one before every card, as the site does', () => {
    const { cards } = all([today(), said()], undefined, OFFERS.slice(0, 2));
    expect(cards.map((c) => [c.kind, c.round?.href])).toEqual([
      ['round', '/feed/round/bus'], ['today', undefined], ['round', '/feed/round/squirrels'], ['week', undefined], ['round', '/feed/round/bus'], ['said', undefined],
    ]);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  });

  it('says so when there is nothing new, and holds a sponsored card back from a short catch-up', () => {
    const { cards, tag } = all([today()], ad);
    expect(cards.map((c) => c.kind)).toEqual(['today', 'week']);
    expect(tag).toBe('Nothing new yet');
  });

  it('ends on tomorrow, once', () => {
    expect(reelMix([]).end).toBeNull();
    const { end } = feed.reelMixOf({ cards: [], next: null, opensAt: '2027-01-21T05:00:00.000Z' }, ctx);
    expect(end).toMatchObject({ word: 'Tomorrow', line: "That's everything for today.", sub: 'A new day starts in 14h', scene: { art: 'quiet.tomorrow' } });
  });

  it("says the site's own fixed words where no card carries them", () => {
    const plain = (text: string): string => text.replace(/&apos;/g, "'").replace(/\s+/g, ' ');
    const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
    const site = plain(['feed', 'feed-mix', 'feed-run', 'feed-card', 'feed-match', 'feed-sponsor', 'feed-said', 'social'].map((name) => read(`./${name}.tsx`)).join('\n'));
    const app = plain(['Feed', 'FeedCards', 'FeedScenes', 'FeedDesk', 'Profile'].map((name) => read(`../../../ios/Afterclass/${name}.swift`)).join('\n'));
    for (const words of [
      'The feed did not load.', 'The rest did not load.', 'Try again', 'That did not save. Tap again.', 'That did not go through. Try again.', 'Get this deal', 'Presented by ', 'Next card by itself',
      'Show less like this', 'Sound and auto-advance', 'Report a player on this card', 'Cancel the report', 'Take back throw ', 'Loading the feed', 'Report sent', 'They are not told who reported them.', 'Send report',
    ]) {
      expect(site, `the site no longer says "${words}"`).toContain(words);
      expect(app, `the app does not say "${words}"`).toContain(words);
    }
  });

  it('asks once for the news when its tab says twice that it is up', () => {
    const desk = readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/FeedDesk.swift', import.meta.url)), 'utf8');
    const woke = desk.slice(desk.indexOf('func woke()'), desk.indexOf('func more()'));
    expect(woke.indexOf('read = .now')).toBeGreaterThan(0);
    expect(woke.indexOf('read = .now')).toBeLessThan(woke.indexOf('await API.shared.get('));
    expect(woke).toContain('else { return read = before }');
  });

  it("uses a shop's deal on the app's own screen for it, and hears when it is used", () => {
    const read = (name: string): string => readFileSync(fileURLToPath(new URL(`../../../ios/Afterclass/${name}.swift`, import.meta.url)), 'utf8');
    expect(read('Feed')).toContain('.fullScreenCover(item: $deals.open) { DealCover(');
    expect(read('Feed')).toContain('.onChange(of: deals.list) { desk.stands(deals.list) }');
    expect(read('FeedDesk')).toContain('let deal = try await deals.take(coupon.placementId)');
    expect(read('FeedDesk')).not.toContain('/slots/coupon/');
    // With the deal up the reel under it neither plays nor counts as looked at.
    expect(read('Feed')).toMatch(/private var up: Bool \{.*deals\.open == nil \}/);
  });

  // Each of these was off in the first pictures of the cards (PR 276).
  it('sets what stands in a card as the site does', () => {
    const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
    const [cards, scenes] = [read('../../../ios/Afterclass/FeedCards.swift'), read('../../../ios/Afterclass/FeedScenes.swift')];
    // A frame that is only wide gives a throw or a tile the height of what is in it: squares are made as squares.
    expect(cards + scenes).not.toMatch(/\.frame\(maxWidth: [^)]*\)\s*\.aspectRatio\(1/);
    expect(read('feed.css')).toMatch(/\.fd-hand \{[^}]*grid-auto-columns: 56px/);
    expect(scenes).toContain('.frame(maxWidth: 56).overlay { inside }');
    // The score is as large as the site's, whatever the height of its face.
    expect(scenes).toMatch(/\.fixedSize\(horizontal: false, vertical: true\)\s*\.frame\(height: type \* 0\.9\)/);
    // A long word is one line, a crew's badge is round at the corners and headlines are balanced.
    expect(scenes).toContain('min(share, 0.44 * CGFloat(Poster.fit(word)))');
    expect(/\.ac-emblem \{[^}]*border-radius: (\d+)%/.exec(read('social.css'))?.[1]).toBe('22');
    expect(scenes).toContain('static let round: CGFloat = 0.22');
    expect(/\.fd-line \{[^}]*\}/.exec(read('feed.css'))?.[0]).toMatch(/line-height: 1\.1;[^}]*text-wrap: balance/);
    expect(cards).toMatch(/Balanced \{ Text\(face\.line\).*Tight\(\)/);
    expect(cards).toContain('.multiple(factor: 1.1)');
  });

  it('lets the bus from a room drive off, with cards to show or only a refusal', () => {
    const feedFront = readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/Feed.swift', import.meta.url)), 'utf8');
    expect(feedFront).toContain('.onChange(of: desk.reel != nil || desk.refused, initial: true)');
    expect(feedFront).toContain('router.arrived(.feed)');
  });

  it('has the halls of a Blackout night, window for window', async () => {
    await expect(`${JSON.stringify(halls)}\n`).toMatchFileSnapshot('../../../ios/Afterclass/Blackout.json');
  });

  it('is what the app reads', async () => {
    const cards = [...TODAY, ...STORED].flatMap((c) => feed.reelOf({ cards: [c], since: at, until: at, hidden: false, tailor: true, rounds: [] }, null, ctx).cards);
    const sent = {
      feed: { ...all([today(), settled(), ...NEWS], ad), cards: [...cards, ...all([today(), settled(), ...NEWS], ad, OFFERS).cards] },
      mix: { ...feed.reelMixOf({ cards: [...MIX, { ...plain, slot: 7 }], next: null, opensAt: '2027-01-21T05:00:00.000Z' }, { ...ctx, zone: 'America/New_York' }) },
      // The reel's own numbers on the site, which the app keeps a copy of (Reel.swift).
      site: {
        sounds: SOUNDS, feel: IN_APP, auto: AUTO_MS, flick: feed.FLICK_MS,
        runs: Array.from({ length: 64 }, (_, i) => i + 1).map((run) => ({ run, last: lastMark(run), next: nextMark(run), mark: isMark(run) })),
        lights: Object.keys(halls).flatMap((art) => [0, 7, 38, 10_000].map((lit) => ({ hall: { art, day: '2027-02-02', lit }, panes: litPanes(drawnHall(art) as Drawn, art, '2027-02-02', lit) }))),
        spans: ['Bo', 'Corner Slice', 'Stuff Yer Face', 'Hansel n Griddle'].map((name) => ({ name, span: wordSpan(name) })),
      },
    };
    expect(MARKS.length).toBeGreaterThan(0);
    // Told on one clock, whatever machine writes it.
    const text = JSON.stringify(sent, null, 1).replace(/(Thu|Fri|Sat|Sun)[^"]*?(AM|PM)/g, 'Fri 6:00 PM');
    await expect(`${text}\n`).toMatchFileSnapshot('../../../ios/Checks/reel.json');
  });
});
