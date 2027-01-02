// @quad/core — the words on the feed's cards (docs/FEED.md §7.7). Each is worked out from the stored
// numbers a card carries and from nothing else. The site and the iPhone app say the same thing because
// both read it here: a page calls these, and the app is sent what they return (faces.ts). Pure: the
// time and the time zone are passed in.
import { REPLAY_MAX_THROWS, outcomeLine, tallyLine, type MomentCard } from '../moments/index.js';
import { ROUND_WORDS, isRoundGame, type RoundGame } from '../rounds/index.js';
import type { RunDone } from '../runs/index.js';
import { NIGHTS, winnersOf, type Side } from '../blackout/index.js';
import { GPA_UNIT, scoreText, type GuildSummary, type PlayerCard } from '../platform/index.js';
import type { QuickResponse } from '../quick/index.js';
import * as wrapped from '../wrapped/index.js';
import type { ClubCard,
  BlackoutCard, BoardMixCard, BracketCard, CallMixCard, CanvasPart, FeedCard, HuntCard, MixCard, NewsCard, ResultCard, RoomWeekCard, SaidCard, SaidRow,
  SettledCard, SharedCard, StampedCard, StandingCard, TerritoryCard, WrappedOpenCard,
} from './index.js';
import type { SponsoredCard } from './sponsor.js';

/** The rooms of the platform a card can borrow its color from (`RoomKey` in apps/web/src/platform/rooms.ts). */
export type CardRoom = 'games' | 'daily' | 'drop' | 'rps' | 'squirrels' | 'bus' | 'exam' | 'sandwich' | 'ground' | 'list' | 'deadline' | 'room' | 'hunt' | 'bracket' | 'blackout' | 'wrapped' | 'guilds' | 'events' | 'feed' | 'scores' | 'account';

const n = (v: number): string => v.toLocaleString('en-US');
const some = (v: number, one: string, many: string): string => `${n(v)} ${v === 1 ? one : many}`;
/** A page on a game's own host, from any address there. */
export const onGame = (url: string, path: string): string => url.replace(/^(https?:\/\/[^/?#]+).*$/, '$1') + path;
/** "Dec 18". */
const monthDay = (iso: string, zone: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });

// ---- The news, today and the settled day ----

/** "@ana, @ben and 4 more": the people a card names, and how many it does not. `count` is everyone. */
export function namesLine(people: readonly Pick<PlayerCard, 'handle'>[], count: number): string {
  const names = people.map((p) => `@${p.handle}`);
  const more = Math.max(0, count - names.length);
  if (more > 0) return `${names.join(', ')} and ${more.toLocaleString('en-US')} more`;
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** How long ago, in the fewest words: "now", "5m", "3h", "2d". */
export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}

/** The one line under a card's art. */
export function lineOf(card: NewsCard): string {
  if (card.kind === 'knockout.rps') return `@${card.winner.handle} knocked out @${card.loser.handle} in round ${card.round}`;
  if (card.kind === 'quick.won') {
    const some = (count: number): string => (count === 1 ? 'a quick match' : `${count.toLocaleString('en-US')} quick matches`);
    if (!card.you) return `${namesLine(card.people, card.count)} won ${card.matches === 1 ? 'a quick match' : 'quick matches'}`;
    if (card.you.won === 0) return `You lost ${some(card.matches)}`;
    if (card.you.lost === 0) return `You won ${some(card.matches)}`;
    return `You won ${card.you.won.toLocaleString('en-US')} of ${card.matches.toLocaleString('en-US')} quick matches`;
  }
  if (card.kind === 'drop.claimed') return `${namesLine(card.people, card.count)} found ${card.drop.name}`;
  return `${namesLine(card.people, card.count)} finished the daily five`;
}

/** The room a card borrows its color from, and where tapping it goes. */
export const ROOM_OF: Readonly<Record<FeedCard['kind'], { readonly room: CardRoom; /** Null: the card leads nowhere, it is played in the  */ readonly href: string | null }>> = {
  today: { room: 'daily', href: '/daily' },
  'daily.finished': { room: 'daily', href: '/daily' },
  'drop.claimed': { room: 'drop', href: '/locker' },
  'knockout.rps': { room: 'rps', href: '/rps' },
  'quick.won': { room: 'rps', href: null },
  held: { room: 'games', href: null },
  tried: { room: 'games', href: null },
  settled: { room: 'daily', href: '/daily' },
  said: { room: 'daily', href: '/daily' },
  added: { room: 'daily', href: '/daily' },
  shared: { room: 'daily', href: '/daily' },
  territory: { room: 'games', href: null },
  stamped: { room: 'room', href: '/room' },
  result: { room: 'games', href: null },
  hunt: { room: 'hunt', href: '/hunt' },
  roomweek: { room: 'room', href: '/room' },
  bracket: { room: 'bracket', href: '/bracket' },
  blackout: { room: 'blackout', href: '/blackout' },
  wrapped: { room: 'wrapped', href: '/wrapped' },
  standing: { room: 'guilds', href: '/guilds' },
  event: { room: 'events', href: '/events' },
  note: { room: 'feed', href: null },
  club: { room: 'events', href: '/whats-on' },
};

/** "yesterday", or "on Dec 18" when the campus skipped days and the latest settled day is older. */
export function whenLine(card: { readonly day: string; readonly yesterday: boolean }): string {
  if (card.yesterday) return 'yesterday';
  return `on ${new Date(`${card.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** "Top 12% on campus" / "4th of 31" said short, from the settled day's stored rank. */
export function settledLine(card: Pick<SettledCard, 'rank' | 'topPercent' | 'players' | 'day' | 'yesterday'>): string {
  if (card.rank === 1) return `You topped the campus ${whenLine(card)}`;
  if (card.topPercent !== null) return `Top ${card.topPercent.toLocaleString('en-US')}% on campus ${whenLine(card)}`;
  return card.yesterday ? "Yesterday's five are settled" : `The five ${whenLine(card)} are settled`;
}

/** "You were 1 of 3 who said Annex": the reader's rarest scored answer. Empty when none scored. */
export function rareLine(card: Pick<SettledCard, 'rare'>): string {
  if (!card.rare) return '';
  return card.rare.count === 1 ? `Only you said ${card.rare.answer}` : `You were 1 of ${card.rare.count.toLocaleString('en-US')} who said ${card.rare.answer}`;
}

/** "You beat 4 of 6 friends". Empty when no friend played. */
export function friendsLine(card: Pick<SettledCard, 'friends'>): string {
  if (!card.friends) return '';
  const { beat, of } = card.friends;
  return `You beat ${beat.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} ${of === 1 ? 'friend' : 'friends'}`;
}

/** "Top 9%" / "#4": the reader's place, short enough for a tag on the scene. */
export function placeTag(card: Pick<SettledCard, 'rank' | 'topPercent'>): string {
  if (card.rank === 1) return '#1';
  if (card.topPercent !== null) return `Top ${card.topPercent.toLocaleString('en-US')}%`;
  return card.rank === null ? '' : `#${card.rank.toLocaleString('en-US')}`;
}

/** "#4 of 31 players". Empty when the day stored no rank. */
export function placeLine(card: Pick<SettledCard, 'rank' | 'players'>): string {
  if (card.rank === null) return '';
  return `#${card.rank.toLocaleString('en-US')} of ${card.players.toLocaleString('en-US')} ${card.players === 1 ? 'player' : 'players'}`;
}

/** "Ends in 3 days" / "Ends today" / "Ends in 5h", from the game's stored end. Empty when it has none or it has passed. */
export function endsLine(endsAt: string | null, now: number): string {
  if (!endsAt) return '';
  const hours = (Date.parse(endsAt) - now) / 3_600_000;
  if (!(hours > 0)) return '';
  if (hours < 1) return 'Ends within the hour';
  if (hours < 24) return `Ends in ${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  return `Ends in ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** The settled card's small line: who the reader beat, on which day when it was not yesterday; else the day's line or the place. */
export function settledSub(card: SettledCard, rare: boolean): string {
  const friends = friendsLine(card);
  if (friends) return card.yesterday ? friends : `${friends} ${whenLine(card)}`;
  return rare ? settledLine(card) : placeLine(card);
}

/** "31 players yesterday, 2 more answers": who a split counts, from the stored day. */
export function saidLine(card: SaidCard): string {
  return `${n(card.players)} ${card.players === 1 ? 'player' : 'players'} ${whenLine(card)}${card.more > 0 ? `, ${n(card.more)} more ${card.more === 1 ? 'answer' : 'answers'}` : ''}`;
}


// ---- What happened to the reader and what the campus is told ----

const PART: Readonly<Record<CanvasPart, string>> = {
  'top-left': 'the top-left', top: 'the top', 'top-right': 'the top-right', left: 'the left side', middle: 'the middle', right: 'the right side',
  'bottom-left': 'the bottom-left', bottom: 'the bottom', 'bottom-right': 'the bottom-right',
};

/** "You lost the top-left of Quad": where the reader's pixels were painted over. */
export function territoryLine(card: Pick<TerritoryCard, 'where'>): string {
  return `You lost ${PART[card.where]} of Quad`;
}

/** "12 pixels, 3 painters". */
export function territorySub(card: Pick<TerritoryCard, 'cells' | 'painters'>): string {
  return `${some(card.cells, 'pixel', 'pixels')}, ${some(card.painters, 'painter', 'painters')}`;
}

/** "You and @sam both said Livi" / "You, @sam and 4 more said Livi". */
export function sharedLine(card: Pick<SharedCard, 'people' | 'count' | 'answer'>): string {
  const [first, second] = card.people;
  const more = card.count - Math.min(2, card.people.length);
  if (!first) return '';
  if (card.count === 1) return `You and @${first.handle} both said ${card.answer}`;
  if (second && more === 0) return `You, @${first.handle} and @${second.handle} said ${card.answer}`;
  return `You, @${first.handle} and ${n(card.count - 1)} more said ${card.answer}`;
}

/** "3 people stamped your wall" / "@ana stamped your wall". */
export function stampedLine(card: Pick<StampedCard, 'people' | 'count'>): string {
  const [first] = card.people;
  if (card.count === 1) return first ? `@${first.handle} stamped your wall` : '1 person stamped your wall';
  return `${n(card.count)} people stamped your wall`;
}

/** "@ana, @ben and 2 more": who they were, when more than one came. Empty when the line already says it. */
export function stampedSub(card: Pick<StampedCard, 'people' | 'count'>): string {
  if (card.count < 2 || card.people.length === 0) return '';
  const names = card.people.map((p) => `@${p.handle}`);
  const more = card.count - names.length;
  if (more > 0) return `${names.join(', ')} and ${n(more)} more`;
  return names.length === 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/** The brightest sides on the card's night, by players: the stored winners once it is over. Empty when nobody has come. */
export function brightest(card: Pick<BlackoutCard, 'over' | 'winners' | 'sides'>): readonly Side[] {
  const zones = card.over ? card.winners : winnersOf(Object.fromEntries(card.sides.map((s) => [s.zone, s.players])));
  return card.sides.filter((s) => zones.includes(s.zone));
}

/** "Busch is the brightest" / "Busch and Livingston are tied" / "Busch won Blackout" / "Every hall is dark". */
export function blackoutLine(card: Pick<BlackoutCard, 'over' | 'winners' | 'sides'>): string {
  const names = brightest(card).map((s) => s.name);
  const all = names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
  if (names.length === 0) return 'Every hall is dark';
  if (card.over) return `${all} won Blackout`;
  return names.length === 1 ? `${all} is the brightest` : `${all} are tied`;
}

/** "38 players there on night 2 of 4". */
export function blackoutSub(card: Pick<BlackoutCard, 'over' | 'winners' | 'sides' | 'night'>): string {
  const [top] = brightest(card);
  const night = card.over ? 'the last night' : `night ${card.night} of ${NIGHTS}`;
  return top ? `${some(top.players, 'player', 'players')} there on ${night}` : 'Play anything to light a window.';
}

/** The hall the card shows: the one still filling on the brightest side, or on the first side while all are dark. */
export function blackoutHall(card: Pick<BlackoutCard, 'over' | 'winners' | 'sides'>): Side['halls'][number] | undefined {
  const side = brightest(card)[0] ?? card.sides[0];
  return side?.halls[side.halls.length - 1];
}

/** "Brower Commons won the bracket". The winner is the entry as staff wrote it. */
export const bracketLine = (card: Pick<BracketCard, 'winner'>): string => `${card.winner} won the bracket`;

/** "1,204 votes from 310 players": the stored counts, never rounded. */
export function bracketSub(card: Pick<BracketCard, 'votes' | 'voters'>): string {
  return `${n(card.votes)} ${card.votes === 1 ? 'vote' : 'votes'} from ${n(card.voters)} ${card.voters === 1 ? 'player' : 'players'}`;
}

/** "Your Spring 2027 Wrapped is here". */
export const wrappedLine = (card: Pick<WrappedOpenCard, 'term'>): string => `Your ${card.term} Wrapped is here`;

/** The first card's own sentence, as the page words it: "41 days you showed up". */
export const wrappedSub = (card: Pick<WrappedOpenCard, 'first'>): string => `${wrapped.cardNumber(card.first.n)} ${wrapped.cardLine(card.first.kind, card.first.n)}`;

/** "@ana has the room of the week" / "Your room is the room of the week". */
export function roomWeekLine(card: Pick<RoomWeekCard, 'owner' | 'mine'>): string {
  return card.mine ? 'Your room is the room of the week' : `@${card.owner.handle} has the room of the week`;
}

/** "41 players found a spot". */
export function huntLine(card: Pick<HuntCard, 'result'>): string {
  return `${some(card.result.finders, 'player', 'players')} found a spot`;
}

/** "9 found them all. Night Owls found the most: 31": the rest of the stored result, as the Hunt's own page says it. */
export function huntSub(card: Pick<HuntCard, 'result'>): string {
  const { fullSets, topCrew } = card.result;
  return [fullSets > 0 ? `${n(fullSets)} found them all.` : '', topCrew ? `${topCrew.name} found the most: ${n(topCrew.finds)}` : ''].filter(Boolean).join(' ');
}

/** "86 players placed 4,210 pixels". */
export function resultLine(card: Pick<ResultCard, 'players' | 'placements'>): string {
  return `${some(card.players, 'player', 'players')} placed ${some(card.placements, 'pixel', 'pixels')}`;
}

/** "Sat, Jan 23, 7 PM", on the clock of the zone it is asked for. */
export function eventWhen(startsAt: string, zone: string): string {
  return new Date(startsAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone }).replace(':00', '');
}

/** "Chess Night, tomorrow, 7 PM, Lucy Stone Hall": under a club's event on its members' feed. */
export function clubSub(card: Pick<ClubCard, 'club' | 'day' | 'startsAt' | 'place' | 'zone'>): string {
  const time = new Date(card.startsAt).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: card.zone }).replace(':00', '');
  return `${card.club}, ${card.day === 'today' ? 'today' : 'tomorrow'} at ${time}, ${card.place}`;
}

/** The month and day on the calendar page. */
export function eventPage(startsAt: string, zone: string): { readonly month: string; readonly day: string } {
  const at = new Date(startsAt);
  return { month: at.toLocaleString('en-US', { month: 'short', timeZone: zone }).toUpperCase(), day: at.toLocaleString('en-US', { day: 'numeric', timeZone: zone }) };
}

/** "Night Owls are #2 of 7 crews this week". */
export function standingLine(card: Pick<StandingCard, 'rank' | 'of'> & { readonly guild: Pick<GuildSummary, 'name'> }): string {
  if (card.of === 1) return `${card.guild.name} is the only crew on the board this week`;
  return card.rank === 1 ? `${card.guild.name} leads ${n(card.of)} crews this week` : `${card.guild.name} is #${n(card.rank)} of ${n(card.of)} crews this week`;
}

/** "Night Owls #2 of 7", for the line under this week's game. */
export function standingShort(card: Pick<StandingCard, 'rank' | 'of'> & { readonly guild: Pick<GuildSummary, 'name'> }): string {
  return `${card.guild.name} #${n(card.rank)} of ${n(card.of)}`;
}

/** A week's archive on the game's own host. */
export function archiveHref(quadUrl: string | null, term: string): string | null {
  return quadUrl ? onGame(quadUrl, `/archives/${encodeURIComponent(term)}`) : null;
}

/** "Dec 18" on a card about a day older than yesterday, so the reader can tell which day it is about. Nothing for yesterday. */
export function dayWord(card: { readonly day: string; readonly yesterday: boolean }): { word?: string } {
  return card.yesterday ? {} : { word: monthDay(`${card.day}T00:00:00Z`, 'UTC') };
}


// ---- The mix ----

/** The room a mix card borrows its color from. */
export const MIX_ROOM: Readonly<Record<MixCard['kind'], CardRoom>> = { pixel: 'games', board: 'scores', earlier: 'feed', crew: 'guilds', event: 'events', match: 'rps', said: 'daily', call: 'daily', moment: 'games', game: 'games', round: 'games', hint: 'drop', room: 'room', sponsor: 'feed' };

/** "3 pixels behind @ben" / "25 pixels ahead of @ben" / "Level with @ben". One unit is said in the singular. */
export function boardLine(card: Pick<BoardMixCard, 'gap' | 'ahead' | 'other' | 'board'>): string {
  if (card.gap === 0) return `Level with @${card.other.handle}`;
  const unit = card.gap === 1 ? card.board.unit.replace(/s$/, '') : card.board.unit;
  return `${scoreText(card.board.unit, card.gap)} ${unit} ${card.ahead ? 'ahead of' : 'behind'} @${card.other.handle}`;
}

/** "4 open seats" / "1 open seat". */
export function seatsLine(guild: { readonly members: number; readonly capacity: number }): string {
  const open = Math.max(0, guild.capacity - guild.members);
  return `${n(open)} open ${open === 1 ? 'seat' : 'seats'}`;
}

/** "in 6h" / "in 20m": how long until the campus day turns over. */
export function until(iso: string, now: number): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));
  return minutes >= 60 ? `in ${Math.round(minutes / 60)}h` : `in ${minutes}m`;
}


// ---- Call it ----

/** A miss this near (the gap as a share of both counts) is said as close: it was. */
export const CLOSE = 0.1;

export type CallOutcome = 'right' | 'close' | 'wrong';

/** How a call went. The two counts of a card always differ, so there is always a right side. */
export function callOutcome(card: Pick<CallMixCard, 'sides'>, picked: string): CallOutcome {
  const [a, b] = card.sides;
  const mine = a.id === picked ? a : b;
  const other = a.id === picked ? b : a;
  if (mine.count > other.count) return 'right';
  return (other.count - mine.count) / Math.max(1, other.count + mine.count) <= CLOSE ? 'close' : 'wrong';
}

/** The poster word of a call, before and after. */
export const CALL_WORD: Readonly<Record<CallOutcome | 'open', string>> = { open: 'Call it', right: 'Right', close: 'Close', wrong: 'Miss' };

/** "Right. 74 said Pizza, 61 said Wings." The small line once the call is made: both real counts. */
export function callLine(card: Pick<CallMixCard, 'sides'>, picked: string): string {
  const [a, b] = card.sides;
  const [top, low] = a.count > b.count ? [a, b] : [b, a];
  const lead = { right: 'Right', close: `Off by ${n(top.count - low.count)}`, wrong: 'Not this time' }[callOutcome(card, picked)];
  return `${lead}. ${n(top.count)} said ${top.answer}, ${n(low.count)} said ${low.answer}.`;
}


// ---- Today's game ----

/** Today's one small line: what the score stands at, the streak it would carry on, or how the game is won. */
export function todaySub(card: Extract<FeedCard, { kind: 'today' }>): string {
  if (card.daily === 'done') return card.result ? `${card.result.score.toLocaleString('en-US')} so far. It settles at midnight.` : '';
  if (card.daily === 'off') return '';
  return card.streak > 0 ? `Day ${card.streak.toLocaleString('en-US')} of your streak.` : 'Say what nobody else says.';
}


// ---- A playable moment ----

/** The room each game's moments borrow their color from. A game not listed is one of the arcade's. */
const ROOM: Readonly<Record<string, CardRoom>> = { daily: 'daily', quick: 'rps', rps: 'rps', quad: 'games', squirrels: 'squirrels', bus: 'bus', exam: 'exam', sandwich: 'sandwich', ground: 'ground', list: 'list', deadline: 'deadline' };

export const momentRoom = (game: string): CardRoom => ROOM[game] ?? 'games';

/** Where a moment that is played in its own game leads. Null: that game cannot be opened from here. */
export function momentHref(game: string, quadUrl: string | null): string | null {
  if (game === 'daily') return '/daily';
  // A score to beat was made on the plain run everybody gets, so the page offers that one first (docs/LAST_BUS.md §4).
  if (game === 'bus') return '/bus?run=today';
  if (game === 'squirrels' || game === 'exam' || game === 'sandwich' || game === 'deadline') return `/${game}`;
  if (game === 'ground') return '/ground';
  if (game === 'list') return '/list';
  if (game === 'quad') return quadUrl ? onGame(quadUrl, '/canvas') : null;
  return null;
}

/** Throws a card asks for: a hand of three, or as many as the match has left. Zero: played elsewhere. */
export function throwsOf(card: Pick<MomentCard, 'game' | 'type' | 'play'>): number {
  if (card.type === 'ghost' && card.game === 'quick') return 3;
  const left = card.play['throws'];
  return card.type === 'replay' && typeof left === 'number' && Number.isInteger(left) ? Math.min(REPLAY_MAX_THROWS, Math.max(0, left)) : 0;
}

/** The number on the plate: the score to beat, the run to end, or where the match stands. */
export function plateOf(card: Pick<MomentCard, 'game' | 'facts' | 'play' | 'type'>): string | null {
  if (card.type === 'replay') return `${String(card.play['mine'] ?? 0)}-${String(card.play['theirs'] ?? 0)}`;
  const { score, streak } = card.facts;
  if (score !== undefined) return scoreText(card.game === 'exam' ? GPA_UNIT : 'points', score);
  return streak !== undefined ? `x${streak.toLocaleString('en-US')}` : null;
}


// ---- A round (§7.17) ----

/** A moment that is another player's round, played in the card. */
export const isRoundMoment = (card: Pick<MomentCard, 'game' | 'type'>): card is Pick<MomentCard, 'game' | 'type'> & { readonly game: RoundGame } => card.type === 'ghost' && isRoundGame(card.game);

/** What a finished round says: the number on the scene, one line, and one small line when there is more to it. */
export interface RoundSaid {
  /** "24", or nothing when the round came to nothing. */
  readonly number: string;
  /** What the number counts, or what happened instead. */
  readonly unit: string;
  readonly line: string;
  readonly sub: string | null;
  /** How the reel takes it: a run carries on with anything but a miss. */
  readonly mood: 'right' | 'level' | 'wrong';
}

/**
 * A finished round in words. `score` is the page's own, which the server's always equals; `done` is null in
 * practice and until the server has answered, and then only the number is known.
 */
export function roundSaid(game: RoundGame, score: number, done: RunDone | null): RoundSaid {
  const words = ROUND_WORDS[game];
  const number = score > 0 ? n(score) : '';
  const unit = score > 0 ? (score === 1 ? words.one : words.many) : words.none;
  const met = done?.round?.against;
  if (met) return { number, unit, line: outcomeLine({ game, type: 'ghost', owner: met }, met.outcome), sub: tallyLine(met), mood: met.outcome === 'beat' ? 'right' : met.outcome === 'level' ? 'level' : 'wrong' };
  const before = done?.before ?? null;
  return {
    number, unit,
    // The plate has the number, so the line never says it again.
    line: score === 0 ? `${words.cue}.` : before === null ? 'Beat that.' : score > before ? 'Your best yet.' : `Your best is ${n(before)}.`,
    sub: done?.round?.left ? "It's in the feed now. Somebody has to beat it." : null,
    mood: score > 0 ? 'right' : 'wrong',
  };
}


// ---- The quick match ----

/** "You beat @sam, 2 to 1" / "@sam beat you, 2 to 1" / "Level with @sam, 1 to 1". */
export function matchLine(result: Extract<QuickResponse, { state: 'played' }>): string {
  const { mine, theirs, outcome } = result.score;
  const who = `@${result.opponent.handle}`;
  if (outcome === 'won') return `You beat ${who}, ${mine} to ${theirs}`;
  if (outcome === 'lost') return `${who} beat you, ${theirs} to ${mine}`;
  return `Level with ${who}, ${mine} to ${theirs}`;
}

/** "3 hands left today" / "1 hand left today" / "That's every hand for today". */
export function leftLine(left: number): string {
  if (left <= 0) return "That's every hand for today";
  return `${left.toLocaleString('en-US')} ${left === 1 ? 'hand' : 'hands'} left today`;
}


// ---- What the campus said ----

/** The line under a split once the reader has upvoted: what they backed, in the card's own words. */
export function backedLine(split: readonly SaidRow[], mine: string | null): string | null {
  const row = split.find((r) => r.id === mine);
  return row ? `You backed ${row.answer}` : null;
}


// ---- A sponsored card ----

/** Where the shop's drop is waiting, in the fewest words. */
export const dropLine = (drop: NonNullable<SponsoredCard['drop']>): string => `${drop.item?.name ?? drop.name} is waiting at ${drop.place}`;

// ---- What a drawing of the canvas lights up ----

/** The cells of the reader's five by five patch that were lost: it sits where it is on the real canvas and grows with what was lost, nine at most. */
export function lostCells(cells: number, where: string): number[] {
  const col = where.includes('left') ? 0 : where.includes('right') ? 3 : 1;
  const row = where.startsWith('top') ? 0 : where.startsWith('bottom') ? 3 : 1;
  return [0, 1, 5, 6, 2, 10, 7, 11, 12].slice(0, Math.max(1, Math.min(9, cells))).map((i) => (row + Math.floor(i / 5)) * 5 + col + (i % 5)).filter((i) => i < 25);
}

/** The cells of a nine by nine canvas that one of its nine parts takes up. */
export function heldCells(part: string): number[] {
  const col = part.includes('left') ? 0 : part.includes('right') ? 2 : 1;
  const row = part.startsWith('top') ? 0 : part.startsWith('bottom') ? 2 : 1;
  return Array.from({ length: 81 }, (_, i) => i).filter((i) => Math.floor((i % 9) / 3) === col && Math.floor(Math.floor(i / 9) / 3) === row);
}

/** How a tile for one prompt's points is colored. */
export const pointTier = (points: number): 'top' | 'mid' | 'low' | 'none' => (points >= 70 ? 'top' : points >= 40 ? 'mid' : points > 0 ? 'low' : 'none');
