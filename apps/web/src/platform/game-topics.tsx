// apps/web — what a game says about itself the first time it is opened (howto.tsx draws it;
// docs/FRONTEND.md §9b-3). Three cards a game: what you do, what makes it good, how it ends. First run
// explains Afterclass and teaches no game, so this is where a player learns one, at its door.
//
// One function a game, given the server's answer its page already holds. A rule's number comes from that
// answer, or from the game's own rules in @quad/core where the answer has none; none is typed here.
import type { CSSProperties } from 'react';
import { bus, daily, quick, squirrels, valentine, type blackout, type drops, type duel, type runs, type vote } from '@quad/core';
import { sideColor } from './blackout-sides';
import { AcornScene, ChainScene, CrownScene, DarkScene, DoorsScene, FieldScene, HalfScene, HandScene, KeptScene, LitScene, MapScene, MetScene, MidnightScene, PairScene, PickScene, PrizeScene, PromptsScene, RareScene, ShoveScene, SidesScene, TagScene, ThiefScene, TookScene, TraysScene } from './game-scenes';
import type { HowCard, Topic } from './howto-topics';

const count = (n: number): string => n.toLocaleString('en-US');
const room = (color: string): CSSProperties => ({ '--room': color, '--room-ink': '#0b0d1c' }) as CSSProperties;
/** A card set after dark. The lamp lights its key and its place in the row, which its own room is too dark for. */
const night = (color: string): CSSProperties => ({ '--room': color, '--room-ink': '#f7f4ea', '--ht-lamp': '#ffd635', '--ht-lamp-ink': '#0b0d1c' }) as CSSProperties;
const NIGHT = night('#2a3070');

/** Today's five prompts (docs/DAILY.md). */
export function dailyCards(d: Pick<daily.DailyState, 'prompts' | 'seconds' | 'guest' | 'pays'>): readonly HowCard[] {
  return [
    { id: 'prompts', word: `${count(d.seconds)}s`, line: `${count(d.prompts)} prompts, ${count(d.seconds)} seconds each.`, sub: 'Type fast. The clock does not stop.', scene: <PromptsScene prompts={d.prompts} seconds={d.seconds} />, light: room('#7cf29a') },
    { id: 'rare', word: 'Rare', line: 'Say what nobody else says.', sub: 'The fewer who said it, the more points.', scene: <RareScene least={daily.MIN_POINTS} most={daily.MAX_POINTS} />, light: room('#a98bff') },
    {
      id: 'once',
      word: 'Once',
      line: 'One go a day. Scores land at campus midnight.',
      ...(d.guest ? { sub: 'Sign in today to keep yours.' } : { sub: `${count(d.pays.play)} tickets now, up to ${count(d.pays.scoreMax)} more then.` }),
      scene: <MidnightScene tickets={d.guest ? 0 : d.pays.play} />,
      light: NIGHT,
    },
  ];
}

/** Rock paper scissors, the quick match (docs/FEED.md §7.6). */
export function rpsCards(): readonly HowCard[] {
  return [
    { id: 'throw', word: 'Throw', line: `Pick ${count(quick.HAND)} throws and lock them in.`, sub: 'Rock, paper or scissors, in any order.', scene: <HandScene />, light: room('#ff9d5c') },
    { id: 'meet', word: 'Meet', line: 'They meet a hand another student locked in.', sub: 'Always a real player, never a bot.', scene: <MetScene />, light: room('#51e9f4') },
    { id: 'take', word: 'Take', line: 'Win more throws than they do.', sub: 'Nobody there yet? Your hand waits for them.', scene: <TookScene />, light: room('#ff4d8f') },
  ];
}

/** Squirrels (docs/SQUIRRELS.md). */
export function squirrelsCards(): readonly HowCard[] {
  return [
    { id: 'tap', word: 'Tap', line: 'Squirrels want your fries. Tap them first.', sub: `You each start with ${count(squirrels.FRIES)}.`, scene: <ThiefScene />, light: room('#6cc552') },
    { id: 'acorns', word: 'Acorns', line: 'Taps drop acorns. Spend them to send your own.', sub: 'Leave the one in a hoodie. That is a student.', scene: <AcornScene />, light: room('#ffd635') },
    { id: 'empty', word: 'Empty', line: 'The first empty tray loses.', sub: `Still going at ${count(squirrels.REGULATION_MS / 1000)} seconds? The fuller tray wins.`, scene: <TraysScene />, light: room('#51e9f4') },
  ];
}

/** Last Bus (docs/LAST_BUS.md). */
export function busCards(): readonly HowCard[] {
  return [
    { id: 'shove', word: 'Shove', line: 'Swipe to shove through the crowd.', sub: 'Everybody gets back up.', scene: <ShoveScene />, light: room('#ffa629') },
    { id: 'chain', word: 'Chain', line: 'Knock people into people for more.', sub: `Your professor is ${count(bus.PTS.prof)}. Crutches cost you ${count(-bus.PTS.crutches)}.`, scene: <ChainScene />, light: room('#51e9f4') },
    { id: 'doors', word: 'Doors', line: 'Miss a bus and its points are gone.', sub: `There are ${count(bus.BUSES)}, each quicker than the last.`, scene: <DoorsScene />, light: room('#7cf29a') },
  ];
}

/** Blackout (docs/BLACKOUT.md). */
export function blackoutCards(b: Pick<blackout.BlackoutView, 'nights' | 'sides'>): readonly HowCard[] {
  return [
    { id: 'dark', word: 'Dark', line: 'Every hall starts the night dark.', sub: `${count(b.nights)} nights. Each one starts over.`, scene: <DarkScene />, light: NIGHT },
    { id: 'lit', word: 'Lit', line: 'Play anything and a window comes on.', sub: 'One a player, every night.', scene: <LitScene />, light: night('#1b2052') },
    { id: 'side', word: 'Side', line: 'Pick a campus to light. No switching.', sub: 'The brightest on the last night wins.', scene: <SidesScene colors={b.sides.map((_, i) => sideColor(i))} />, light: NIGHT },
  ];
}

/** The Hunt (docs/DROPS.md §9). */
export function huntCards({ season }: Pick<drops.SeasonResponse, 'season'>): readonly HowCard[] {
  if (!season) return [];
  const spots = season.spots.length;
  return [
    { id: 'spots', word: 'Spots', line: spots > 0 ? `${count(spots)} ${spots === 1 ? 'spot' : 'spots'} around campus. Go find them.` : 'Spots around campus. Go find them.', sub: 'Each one says where it is.', scene: <MapScene spots={spots} />, light: room('#19c2a0') },
    { id: 'tap', word: 'Tap', line: 'Hold your phone to the tag, or scan its code.', sub: 'What you find is yours to keep.', scene: <TagScene />, light: room('#ffd635') },
    { id: 'set', word: 'Set', line: 'Find them all and this is yours too.', sub: 'Every find counts for your crew.', scene: <PrizeScene item={season.bonus.item} />, light: room('#a98bff') },
  ];
}

/** The bracket (docs/BRACKET.md). */
export function bracketCards(b: Pick<vote.BracketView, 'entries'>): readonly HowCard[] {
  const field = b.entries?.length ?? 0;
  return [
    { id: 'field', word: 'Field', line: field > 0 ? `${count(field)} things on campus. One winner.` : 'Things on campus. One winner.', scene: <FieldScene />, light: room('#ffd635') },
    { id: 'vote', word: 'Vote', line: 'Pick one in every matchup.', sub: 'A vote cannot be changed.', scene: <PickScene />, light: room('#7cf29a') },
    { id: 'round', word: 'Round', line: 'A new round every day.', sub: 'The side with more votes goes through.', scene: <CrownScene />, light: room('#51e9f4') },
  ];
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });

/** Valentine (docs/VALENTINE.md). */
export function valentineCards({ season }: Pick<valentine.ValentineView, 'season'>): readonly HowCard[] {
  return [
    { id: 'day', word: 'A day', line: `A small game a day, ${count(valentine.GAME_DAYS)} days.`, sub: 'What you pick is what you are matched on.', scene: <HalfScene />, light: room('#ff9ab8') },
    { id: 'join', word: 'Join', line: `Join, and matches come out ${DAY.format(new Date(season.revealAt))}.`, sub: 'One person from your campus, if one fits.', scene: <PairScene />, light: room('#ffd635') },
    { id: 'yours', word: 'Yours', line: 'Only your match sees the contact you give.', sub: 'Leave any time and your answers are deleted.', scene: <KeptScene />, light: room('#a98bff') },
  ];
}

/** Each game and the answer its page holds. */
export interface GameData {
  readonly daily: daily.DailyState;
  readonly rps: quick.QuickHome;
  readonly squirrels: Pick<duel.DuelHome, 'open'>;
  readonly bus: Pick<runs.RunHome, 'open'>;
  readonly blackout: blackout.BlackoutView;
  readonly hunt: drops.SeasonResponse;
  readonly bracket: vote.BracketView;
  readonly valentine: valentine.ValentineView;
}

/** Each opens by itself while there is something in the game to do, and never over a game already begun. */
export const GAME_TOPICS: { readonly [K in keyof GameData]: Topic<GameData[K]> } = {
  daily: { title: 'How Daily works', version: 1, path: '/api/v1/daily', due: (d) => d.status === 'ready', cards: dailyCards },
  rps: { title: 'How RPS works', version: 1, path: '/api/v1/quick', due: (q) => q.open && q.left > 0, cards: rpsCards },
  squirrels: { title: 'How Squirrels works', version: 1, path: '/api/v1/duels/squirrels', due: (s) => s.open, cards: squirrelsCards },
  bus: { title: 'How Last Bus works', version: 1, path: '/api/v1/runs/bus', due: (b) => b.open, cards: busCards },
  blackout: { title: 'How Blackout works', version: 1, path: '/api/v1/blackout', due: (b) => b.state !== 'over', cards: blackoutCards },
  hunt: { title: 'How the Hunt works', version: 1, path: '/api/v1/hunt', due: (h) => h.season !== null && h.season.hunt && h.season.state !== 'ended', cards: huntCards },
  bracket: { title: 'How the bracket works', version: 1, path: '/api/v1/bracket', due: (b) => b.state === 'soon' || b.state === 'voting', cards: bracketCards },
  valentine: { title: 'How Valentine works', version: 1, path: '/api/v1/valentine', due: (v) => v.phase === 'open' && v.standing === 'player', cards: valentineCards },
};
