// @quad/core — the feed as the iPhone app draws it (docs/FEED.md §12, docs/IOS.md §1k). The site draws
// each card itself from the numbers it carries. The app is sent the card finished: its words
// (words.ts), which of the site's drawings stands in the scene and what is filled into it, who is
// named, and what the key opens. A new kind of card is then a case here and nothing in the app.
import type { ItemArt } from '../art/index.js';
import * as moments from '../moments/index.js';
import { ROUND_WORDS, type RoundGame, type RoundOffer } from '../rounds/index.js';
import type { GuildEmblem, PlayerCard } from '../platform/index.js';
import type { QuickResponse } from '../quick/index.js';
import { keySaid } from '../turns/index.js';
import { cardNumber } from '../wrapped/index.js';
import { CAMPUS_KINDS, NAMED_MAX, STAMPS_DRAWN, withRounds, YOURS_KINDS, type FeedCard, type FeedResponse, type MixCard, type MixResponse, type NewsCard, type SaidCard, type SaidRow, type StandingCard, type StoredCard } from './index.js';
import { catchUpPlace, type SponsoredCard } from './sponsor.js';
import {
  ago, archiveHref, backedLine, blackoutHall, blackoutLine, blackoutSub, boardLine, clubSub, bracketLine, bracketSub, CALL_WORD, callLine, callOutcome, dayWord, dropLine, endsLine, eventPage, eventWhen, heldCells, huntLine, huntSub, isRoundMoment,
  leftLine, lineOf, lostCells, matchLine, MIX_ROOM, momentHref, momentRoom, onGame, placeTag, plateOf, pointTier, rareLine, resultLine, ROOM_OF, roomWeekLine, saidLine, seatsLine, settledLine,
  settledSub, sharedLine, stampedLine, stampedSub, standingLine, standingShort, territoryLine, territorySub, throwsOf, todaySub, until, wrappedLine, wrappedSub, type CallOutcome, type CardRoom,
} from './words.js';

/** What stands in a card's scene. Every part but `art` is only there when the scene has it. */
export interface Scene {
  /** One of the site's drawings by its name in the app (`Drawings.json`). Empty: the room's color alone. */
  readonly art: string;
  /** The players drawn into it, in the order the drawing seats them. */
  readonly people?: readonly PlayerCard[];
  /** The words of its tags and signs, by name. */
  readonly words?: Readonly<Record<string, string>>;
  /** Colors it is filled with, by name, `#rrggbb`. */
  readonly colors?: Readonly<Record<string, string>>;
  /** The cells of its canvas that are lit, and their color. No color: the first player's own. */
  readonly lit?: readonly number[];
  readonly light?: string;
  /** Stamps on a wall, by name. */
  readonly stamps?: readonly string[];
  /** What stands on the plinth or the counter: an item, a crew's emblem, or something not found yet. */
  readonly item?: ItemArt;
  readonly emblem?: GuildEmblem;
  readonly mystery?: true;
  /** The week whose timelapse plays in the frame. */
  readonly film?: string;
  /** A settled game's score, with what each prompt was worth. */
  readonly score?: { readonly total: string; readonly tiles: ReadonlyArray<{ readonly points: string; readonly tier: ReturnType<typeof pointTier> }> };
  /** One of Blackout's halls on its night, with this many windows lit. The app has its windows and fetches its picture. */
  readonly hall?: { readonly art: string; readonly day: string; readonly lit: number };
  /** A shop's logo: a file of ours. */
  readonly logo?: string;
}

/** One card, finished: a scene, one line, at most one small line and one key. */
export interface Face {
  readonly room: CardRoom;
  /** The card's own colors, when they are not its room's. */
  readonly color?: string;
  readonly ink?: string;
  /** The poster word behind the scene. */
  readonly word?: string;
  readonly line: string;
  /** Where a tap on the line goes. */
  readonly to?: string;
  readonly sub?: string;
  /** A path on the platform, or a whole address on a game's own host. */
  /** `said`: the key read aloud, when its words alone do not say what it opens. */
  readonly key?: { readonly label: string; readonly href: string; readonly said?: string };
  /** A sticker on the scene. `flame`: with the streak's mark. */
  readonly tag?: { readonly text: string; readonly flame?: true };
  /** News about the reader: the counter's edge is lit. */
  readonly you?: true;
  /** The players it names, for the rail. */
  readonly people: readonly PlayerCard[];
  readonly scene: Scene;
}

/** What a card is besides its face: what is played in it. */
export interface ReelCard {
  readonly id: string;
  readonly kind: string;
  /** It came from the mix: what the reader did with it is reported against `id`. */
  readonly mix?: true;
  readonly face: Face;
  readonly call?: { readonly sides: ReadonlyArray<{ readonly id: string; readonly answer: string; readonly count: number; readonly outcome: CallOutcome; readonly word: string; readonly line: string }> };
  readonly said?: { readonly day: string; readonly split: readonly SaidRow[]; readonly mine: string | null };
  readonly match?: { readonly left: number };
  /** `throws`: how many the reader picks in the card. Zero: the try is taken and the game opened at `href`. */
  readonly moment?: { readonly id: string; readonly throws: number; readonly key: string; readonly href: string | null };
  readonly sponsor?: { readonly name: string; readonly href: string; readonly coupon: SponsoredCard['coupon'] };
  /** A round (§7.17): the card is the page at `href`, which draws it and plays it (docs/IOS.md §1n). */
  readonly round?: { readonly game: RoundGame; readonly href: string };
}

/** GET /api/v1/feed?as=reel */
export interface ReelResponse {
  /** The catch-up in the order it is read, today first, with this week's game and the sponsored card in their places. */
  readonly cards: readonly ReelCard[];
  readonly until: string;
  /** The sticker on the first card after the catch-up. */
  readonly tag: string;
}

/** GET /api/v1/feed/mix?as=reel */
export interface ReelMixResponse {
  readonly cards: readonly ReelCard[];
  readonly next: number | null;
  /** The last card, once there is nothing more to show today. */
  readonly end: Face | null;
}

/** What a played card says, added to the answer of a card played in the app (`?as=reel`). */
export interface Told {
  readonly line: string;
  readonly sub?: string;
}

/** This week's game, when it can be played. */
export interface ReelWeek {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly url: string;
  readonly endsAt: string | null;
}

/** What a face needs besides the card. */
export interface FaceContext {
  readonly now: number;
  /** The campus's time zone: an event is told on the campus's own clock. */
  readonly zone: string;
  /** Where Quad is played, when it is open. */
  readonly quadUrl: string | null;
}

/** A quick match, once the hand is locked. */
export function matchTold(result: QuickResponse): Told {
  return { line: result.state === 'played' ? matchLine(result) : 'Locked in. The next player meets it.', sub: leftLine(result.left) };
}

/** A try at a moment, once it is decided. */
export function momentTold(card: Pick<moments.MomentCard, 'game' | 'type' | 'owner'>, outcome: Exclude<moments.Outcome, 'open'>, tally: moments.TryResponse['tally']): Told {
  return { line: moments.outcomeLine(card, outcome), ...sub(moments.tallyLine(tally) ?? '') };
}

/** The week's board a card is about, on the scores page: that page opens on its first board when none is asked for. */
export const boardHref = (board: { readonly id: string }): string => `/scores?board=${encodeURIComponent(board.id)}&period=week`;

const n = (v: number): string => v.toLocaleString('en-US');
/** Quad's own red, for the cards about its canvas. */
const QUAD = { color: '#cc0033', ink: '#ffffff' } as const;
/** The light of a card that is about nothing in particular. */
const NIGHT = { color: '#2a3070', ink: '#f7f4ea' } as const;
const TIERS = { top: '#7cf29a', mid: '#3ddc84', low: '#1f9d57', none: '#2a3070' } as const;
/** The tag that counts who a drawing had no room for. */
const more = (left: number): { readonly words?: Readonly<Record<string, string>> } => (left > 0 ? { words: { more: `+${n(left)}` } } : {});
const sub = (text: string): { readonly sub?: string } => (text ? { sub: text } : {});
const profile = (p: Pick<PlayerCard, 'handle'>): string => `/u/${encodeURIComponent(p.handle)}`;

type ArtCard = Pick<moments.MomentCard, 'game' | 'type' | 'owner' | 'facts' | 'play'>;

/** Ground somebody holds, or the player and the number to beat (`MomentArt` on the site). */
function momentScene(card: ArtCard, mood: 'glad' | 'out' | 'plain'): Scene {
  if (card.type === 'turf' && card.facts.held !== undefined && mood === 'glad') {
    return { art: 'turf', people: [card.owner], words: { held: n(card.facts.held) }, lit: heldCells(String(card.play['part'] ?? 'middle')) };
  }
  const plate = plateOf(card);
  return { art: `moment.${mood}`, people: [card.owner], ...(plate === null ? {} : { words: { plate } }) };
}

/** News: its scene, its line and how long ago. */
function newsFace(card: NewsCard, ctx: FaceContext): Face {
  const { room, href } = ROOM_OF[card.kind];
  const base = { room, line: lineOf(card), sub: ago(card.at, ctx.now), ...(href ? { to: href } : {}), ...(card.closeness === 'you' ? { you: true as const } : {}) };
  if (card.kind === 'knockout.rps') return { ...base, word: `Round ${card.round}`, people: [card.winner, card.loser], scene: { art: 'knockout', people: [card.winner, card.loser] } };
  if (card.kind === 'drop.claimed') {
    const beside = card.people.slice(0, 2);
    return { ...base, word: 'Found', people: card.people, scene: { art: `drop.${beside.length}`, people: beside, ...more(card.count - beside.length), ...(card.drop.item ? { item: card.drop.item.art } : {}) } };
  }
  const shown = card.people.slice(0, NAMED_MAX);
  const scene = { people: shown, ...more(card.count - shown.length) };
  if (card.kind === 'quick.won') return { ...base, word: card.you ? 'You' : 'Won', people: card.people, scene: { art: `won.${shown.length}`, ...scene } };
  return { ...base, word: 'Five', people: card.people, scene: { art: `finished.${shown.length}`, ...scene } };
}

function saidFace(card: SaidCard): Face {
  return { room: 'daily', word: 'Said', line: card.prompt, sub: backedLine(card.split, card.mine) ?? saidLine(card), people: [], scene: { art: '' } };
}

const saidPart = (card: SaidCard): Pick<ReelCard, 'said'> => ({ said: { day: card.day, split: card.split, mine: card.mine } });

function standingFace(card: StandingCard): Face {
  const points = card.guild.weekScore;
  return {
    room: 'guilds', word: `#${n(card.rank)}`, line: standingLine(card), sub: `${n(points)} ${points === 1 ? 'point' : 'points'}`,
    key: { label: 'See the crew', href: `/guilds/${encodeURIComponent(card.guild.slug)}` }, people: [], scene: { art: 'drop.0', emblem: card.guild.emblem },
  };
}

/** What happened to the reader, and what the whole campus is told. */
function storedFace(card: StoredCard, ctx: FaceContext): Face {
  switch (card.kind) {
    case 'settled': {
      const rare = rareLine(card);
      const place = placeTag(card);
      return {
        room: 'daily', line: rare || settledLine(card), ...sub(settledSub(card, rare !== '')), ...(rare && place ? { tag: { text: place } } : {}),
        key: { label: 'See the answers', href: '/daily' }, people: [],
        scene: { art: '', score: { total: n(card.score), tiles: card.points.map((p) => ({ points: n(p), tier: pointTier(p) })) } },
      };
    }
    case 'said': return saidFace(card);
    case 'standing': return standingFace(card);
    case 'territory':
      return {
        room: 'games', ...QUAD, line: territoryLine(card), sub: territorySub(card), ...(ctx.quadUrl ? { key: { label: 'Take them back', href: onGame(ctx.quadUrl, '/canvas') } } : {}),
        people: [], scene: { art: 'territory', words: { lost: `-${n(card.cells)}` }, lit: lostCells(card.cells, card.where), light: '#ff4d8f' },
      };
    case 'held': {
      const first = card.people[0];
      return {
        room: momentRoom(card.game), word: 'Yours', line: moments.heldLine(card), ...(first ? { key: { label: `See @${first.handle}`, href: profile(first) } } : {}),
        people: card.people, scene: first ? { art: 'moment.glad', people: [first] } : { art: 'join' },
      };
    }
    case 'tried':
      return {
        room: momentRoom(card.game), word: card.outcome === 'beat' ? 'Beat' : card.outcome === 'level' ? 'Level' : 'Miss', line: moments.triedLine(card),
        key: { label: `See @${card.owner.handle}`, href: profile(card.owner) }, people: [card.owner], scene: momentScene(card, card.outcome === 'beat' ? 'out' : 'glad'),
      };
    case 'added':
      return { room: 'daily', ...dayWord(card), line: 'You were right. We added it.', sub: `${card.answer}, +${n(card.points)}`, key: { label: 'See the answers', href: '/daily' }, people: [], scene: { art: 'added' } };
    case 'stamped': {
      const stamps = card.stamps.slice(0, STAMPS_DRAWN);
      // A card about stamps always has one; with none left to draw the wall is not shown empty.
      return { room: 'room', line: stampedLine(card), ...sub(stampedSub(card)), key: { label: 'See your wall', href: '/room' }, people: card.people, scene: stamps.length > 0 ? { art: `stamped.${stamps.length}`, stamps } : { art: 'roomweek' } };
    }
    case 'bracket': return { room: 'bracket', line: bracketLine(card), sub: bracketSub(card), key: { label: 'See the bracket', href: '/bracket' }, people: [], scene: { art: 'bracket' } };
    case 'wrapped': {
      // The number is set smaller the longer it is: three sizes, each its own drawing.
      const text = cardNumber(card.first.n);
      const [art, name] = text.length > 5 ? ['wrapped.long', 'number'] : text.length > 3 ? ['wrapped.mid', 'num'] : ['wrapped.short', 'n'];
      return { room: 'wrapped', line: wrappedLine(card), sub: wrappedSub(card), key: { label: 'Open it', href: '/wrapped' }, people: [], scene: { art, words: { [name]: text } } };
    }
    case 'roomweek':
      return {
        room: 'room', line: roomWeekLine(card), key: card.mine ? { label: 'See your room', href: '/room' } : { label: 'Visit', href: `/room/${encodeURIComponent(card.owner.handle)}` },
        people: card.mine ? [] : [card.owner], scene: { art: 'roomweek' },
      };
    case 'shared': {
      const [first] = card.people;
      const shown = card.people.slice(0, 2);
      return { room: 'daily', ...dayWord(card), line: sharedLine(card), ...(first ? { key: { label: `See @${first.handle}`, href: profile(first) } } : {}), people: card.people, scene: { art: `shared.${Math.max(1, shown.length)}`, people: shown } };
    }
    case 'result': {
      const href = archiveHref(ctx.quadUrl, card.term);
      return {
        room: 'games', ...QUAD, line: resultLine(card), ...(card.top ? { sub: `@${card.top.player.handle} placed the most: ${n(card.top.placed)}` } : {}),
        ...(href ? { key: { label: 'See the canvas', href } } : {}), people: card.top ? [card.top.player] : [], scene: { art: 'result', film: card.term },
      };
    }
    case 'blackout': {
      const hall = blackoutHall(card);
      return { room: 'blackout', line: blackoutLine(card), sub: blackoutSub(card), key: { label: 'See the halls', href: '/blackout' }, people: [], scene: { art: '', ...(hall ? { hall: { art: hall.art, day: card.day, lit: hall.lit } } : {}) } };
    }
    case 'hunt': return { room: 'hunt', word: 'Hunt', line: huntLine(card), ...sub(huntSub(card)), key: { label: 'See The Hunt', href: '/hunt' }, people: [], scene: { art: 'hunt', words: { finds: n(card.result.finds) } } };
    case 'event': return eventFace(card, ctx);
    case 'club': return { room: 'events', line: card.title, sub: clubSub(card), key: { label: "See what's on", href: '/whats-on' }, people: [], scene: { art: 'event', words: { ...eventPage(card.startsAt, card.zone) } } };
    case 'note': return { room: 'feed', line: card.line, ...(card.href ? { key: { label: 'Open', href: card.href } } : {}), people: [], scene: { art: 'note' } };
  }
}

function eventFace(card: Extract<StoredCard, { kind: 'event' }>, ctx: FaceContext): Face {
  return {
    room: 'events', line: card.title, sub: eventWhen(card.startsAt, ctx.zone), key: { label: card.open ? 'Sign up' : 'See it', href: `/events/${encodeURIComponent(card.slug)}` },
    people: [], scene: { art: 'event', words: { ...eventPage(card.startsAt, ctx.zone) } },
  };
}

function todayFace(card: Extract<FeedCard, { kind: 'today' }>): Face {
  // No daily today: the first card is the arcade, and never a game that is not there.
  if (card.daily === 'off') {
    return {
      room: 'games', color: '#2743ff', ink: '#ffffff', word: 'Arcade', line: 'Pick a game.', ...(card.streak > 0 ? { sub: `Any game keeps your ${n(card.streak)}-day streak.` } : {}),
      key: { label: 'Open the arcade', href: '/arcade' }, people: [], scene: { art: 'cabinet' },
    };
  }
  const done = card.daily === 'done';
  const points = done ? card.result?.points : undefined;
  return {
    room: 'daily', word: 'Daily', line: done ? "Today's five are done." : "Today's five are up.",
    ...sub(todaySub(card)),
    ...(done ? {} : { key: { label: 'Give me five', href: '/daily' } }),
    ...(card.streak > 0 ? { tag: { text: `Day ${n(card.streak)}`, flame: true as const } } : {}),
    people: [],
    scene: points ? { art: 'today.done', colors: Object.fromEntries(points.map((p, i) => [`$tile${i}`, TIERS[pointTier(p)]])) } : { art: 'today.open' },
  };
}

/** This week's game on its own cover, and where the reader's crew stands in it. */
function weekFace(week: ReelWeek, crew: StandingCard | null, ctx: FaceContext): Face {
  return { room: 'games', line: week.tagline, ...sub([endsLine(week.endsAt, ctx.now), crew ? standingShort(crew) : ''].filter(Boolean).join('. ')), key: { label: `Play ${week.name}`, href: week.url }, people: [], scene: { art: `cover.${week.id}` } };
}

/** A round before it is played. The face is what stands there until the page with the game in it is up, and what VoiceOver reads. */
function roundCard(id: string, offer: RoundOffer, part: Partial<ReelCard> = {}, against?: Extract<MixCard, { kind: 'moment' }>): ReelCard {
  const said = against ? moments.lines(against) : null;
  return {
    id, kind: 'round', ...part,
    face: {
      room: momentRoom(offer.game), line: said?.line ?? `${ROUND_WORDS[offer.game].cue}.`, ...sub(said ? (said.small ?? '') : offer.name), people: against ? [against.owner] : [],
      scene: { art: `cover.${offer.game}` },
    },
    round: { game: offer.game, href: `/feed/round/${offer.game}${against ? `?moment=${encodeURIComponent(against.moment)}` : ''}` },
  };
}

/** It says "Sponsored" and who presents it wherever it is drawn (SPONSOR-INV-1): the app sets both from `sponsor`. */
function sponsored(card: SponsoredCard): ReelCard {
  return {
    id: card.id, kind: 'sponsor',
    face: {
      room: 'feed', word: card.sponsor, line: card.text, ...(card.drop ? { sub: dropLine(card.drop) } : {}), key: { label: 'Visit', href: card.href }, people: [],
      scene: { art: `shop.${card.look.kind}`, colors: { $shop: card.look.color }, ...(card.look.logo ?? card.image ? { logo: (card.look.logo ?? card.image) as string } : {}), ...(card.drop?.item ? { item: card.drop.item.art } : {}) },
    },
    sponsor: { name: card.sponsor, href: card.href, coupon: card.coupon },
  };
}

/** The catch-up as the app reads it: today, what happened to the reader, this week's game, what the campus is told, then the news. */
export function reelOf(feed: FeedResponse, week: ReelWeek | null, ctx: FaceContext): ReelResponse {
  const today = feed.cards.find((c) => c.kind === 'today');
  const kinds = (all: readonly string[]): StoredCard[] => feed.cards.filter((c): c is StoredCard => all.includes(c.kind));
  const [yours, told] = [kinds(YOURS_KINDS), kinds(CAMPUS_KINDS)];
  const news = feed.cards.filter((c): c is NewsCard => c.kind !== 'today' && !YOURS_KINDS.some((k) => k === c.kind) && !CAMPUS_KINDS.some((k) => k === c.kind));
  const crew = yours.find((c): c is StandingCard => c.kind === 'standing') ?? null;
  const card = (c: StoredCard): ReelCard => ({ id: c.id, kind: c.kind, face: storedFace(c, ctx), ...(c.kind === 'said' ? saidPart(c) : {}) });
  const cards: ReelCard[] = [
    ...(today ? [{ id: today.id, kind: 'today', face: todayFace(today) }] : []),
    // The card of this week's game says where the crew stands in it; the standing is a card of its own only without one.
    ...yours.filter((c) => c.kind !== 'standing' || week?.id !== c.gameId).map(card),
    ...(week ? [{ id: `week:${week.id}`, kind: 'week', face: weekFace(week, crew, ctx) }] : []),
    ...told.map(card),
    ...news.map((c) => ({ id: c.id, kind: c.kind, face: newsFace(c, ctx) })),
  ];
  const place = feed.sponsored ? catchUpPlace(cards.length) : null;
  if (feed.sponsored && place !== null) cards.splice(place, 0, sponsored(feed.sponsored));
  // A round before every card: what the feed opens on is a game (§7.17).
  const reel = withRounds(cards, feed.rounds).map((stop) => ('card' in stop ? stop.card : roundCard(`round:${stop.nth}`, stop.round)));
  return { cards: reel, until: feed.until, tag: yours.length + told.length + news.length === 0 ? 'Nothing new yet' : 'Caught up' };
}

/** One card of the mix. Null: it is about a game that cannot be opened from here. */
function mixCard(card: MixCard, ctx: FaceContext): ReelCard | null {
  if (card.kind === 'sponsor') return sponsored(card);
  const { id, kind } = card;
  const room = MIX_ROOM[kind];
  const of = (face: Omit<Face, 'people'> & { readonly people?: readonly PlayerCard[] }, part: Partial<ReelCard> = {}): ReelCard => ({ id, kind, mix: true, face: { people: [], ...face }, ...part });
  switch (card.kind) {
    case 'call':
      return of({ room, word: CALL_WORD.open, line: card.prompt, sub: 'Which did more players say?', scene: { art: '' } }, {
        call: { sides: card.sides.map((side) => { const outcome = callOutcome(card, side.id); return { ...side, outcome, word: CALL_WORD[outcome], line: callLine(card, side.id) }; }) },
      });
    case 'round': return roundCard(id, card, { mix: true });
    case 'match': return of({ room, word: 'Quick match', line: 'Rock, paper, scissors. Best of three.', sub: leftLine(card.left), scene: { art: 'match.open' } }, { match: { left: card.left } });
    case 'said': return of(saidFace(card.said), saidPart(card.said));
    case 'earlier': return of(newsFace(card.news, ctx));
    case 'moment': {
      if (isRoundMoment(card)) return roundCard(id, { game: card.game, name: '' }, { mix: true }, card);
      const words = moments.wordsOf(card.game, card.type);
      const href = momentHref(card.game, ctx.quadUrl);
      if (!words || (moments.DEFERRED.has(card.type) && href === null)) return null;
      const { line, small } = moments.lines(card);
      return of({ room: momentRoom(card.game), ...(card.game === 'quad' ? QUAD : {}), word: words.poster, line, ...(small ? { sub: small } : {}), people: [card.owner], scene: momentScene(card, 'glad') }, {
        moment: { id: card.moment, throws: throwsOf(card), key: words.key, href },
      });
    }
    case 'game': {
      const said = keySaid(card.words, card.name);
      return of({ room: momentRoom(card.game), line: card.words.line, ...sub(card.words.sub ?? ''), key: { label: card.words.key, href: card.words.href, ...(said ? { said } : {}) }, scene: { art: `cover.${card.game}` } });
    }
    case 'pixel': return ctx.quadUrl ? of({ room, ...QUAD, word: 'Quad', line: 'Your pixel is ready.', key: { label: 'Place it', href: onGame(ctx.quadUrl, '/canvas') }, scene: { art: 'pixel' } }) : null;
    case 'board':
      return of({ room, word: `#${n(card.rank)}`, line: boardLine(card), sub: `#${n(card.rank)} on ${card.board.name}`, key: { label: 'See the board', href: boardHref(card.board) }, people: [card.other], scene: { art: card.ahead ? 'board.ahead' : 'board.behind', people: [card.other] } });
    case 'room':
      return of({
        room, word: 'Room', line: card.lit ? `@${card.owner.handle} is in` : `@${card.owner.handle}'s door is open`, sub: card.lit ? 'They played today. Go leave a stamp.' : 'Go see the place.',
        key: { label: 'Visit', href: `/room/${encodeURIComponent(card.owner.handle)}` }, people: [card.owner], scene: { art: card.lit ? 'door.lit' : 'door.dark', people: [card.owner] },
      });
    case 'hint':
      return of({ room, word: 'Hint', line: card.drop.hint, sub: `${card.drop.name} is out there. Find it and tap or scan it.`, key: { label: 'See the drops', href: '/drops' }, scene: { art: 'drop.0', mystery: true } });
    case 'event': return of(eventFace(card.event, ctx));
    case 'crew':
      return of({ room, word: 'Crew', line: card.guild.name, sub: seatsLine(card.guild), key: { label: 'Meet them', href: `/guilds/${encodeURIComponent(card.guild.slug)}` }, scene: { art: '', emblem: card.guild.emblem } });
  }
}

/** A page of the mix as the app reads it. */
export function reelMixOf(mix: MixResponse, ctx: FaceContext): ReelMixResponse {
  return {
    cards: mix.cards.flatMap((card) => mixCard(card, ctx) ?? []),
    next: mix.next,
    end: mix.next === null ? { room: 'feed', ...NIGHT, word: 'Tomorrow', line: "That's everything for today.", ...(mix.opensAt ? { sub: `A new day starts ${until(mix.opensAt, ctx.now)}` } : {}), people: [], scene: { art: 'quiet.tomorrow' } } : null,
  };
}
