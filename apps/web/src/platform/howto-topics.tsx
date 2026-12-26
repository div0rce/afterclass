// apps/web — what the how-tos say (howto.tsx draws them; docs/FRONTEND.md §9b-2). One function a topic,
// each given the server's own answer, so no number a rule turns on is written here.
import type { CSSProperties, ReactNode } from 'react';
import { platform } from '@quad/core';
import { CrewScene } from './first-art';
import { GAME_TOPICS, type GameData } from './game-topics';
import {
  BackScene,
  BothScene,
  DailiesScene,
  FeeScene,
  FoundScene,
  FreezeScene,
  HeldScene,
  LinkScene,
  ListedScene,
  NoCashScene,
  PrivateScene,
  SeatsScene,
  StallScene,
  StartScene,
  StreakScene,
  WeekScene,
} from './howto-art';

/** One card of a how-to: the word on its poster, one line, and at most one line of small print. */
export interface HowCard {
  readonly id: string;
  readonly word: string;
  readonly line: string;
  readonly sub?: string;
  readonly scene: ReactNode;
  readonly light: CSSProperties;
}

export interface Topic<T> {
  /** What the "?" key is called, and the how-to itself. */
  readonly title: string;
  /** Raised when the how-to says something new: every player is then shown it once more. */
  readonly version: number;
  /** Where its numbers come from. */
  readonly path: string;
  /** Has its subject started to matter to this player? Until then it waits behind its key. */
  readonly due: (data: T) => boolean;
  readonly cards: (data: T) => readonly HowCard[];
}

const count = (n: number): string => n.toLocaleString('en-US');
const days = (n: number): string => (n === 1 ? 'a day' : `${count(n)} days`);
const every = (n: number): string => (n === 1 ? 'every day' : `every ${count(n)} days`);
const room = (color: string, ink = '#0b0d1c'): CSSProperties => ({ '--room': color, '--room-ink': ink }) as CSSProperties;

/** The streak, its freezes and the dailies (docs/RETENTION.md): the five rules, one card each. */
export function streakCards(s: platform.StreakResponse): readonly HowCard[] {
  return [
    { id: 'streak', word: 'Streak', line: 'One play a day keeps it lit.', sub: 'Any game, before campus midnight.', scene: <StreakScene />, light: room('#ffb38f') },
    {
      id: 'freeze',
      word: 'Freeze',
      line: 'Miss a day and a freeze covers it, by itself.',
      sub: 'Miss more than you hold and it starts over.',
      scene: <FreezeScene />,
      light: room('#51e9f4'),
    },
    {
      id: 'held',
      word: `×${count(s.maxFreezes)}`,
      line: `Hold up to ${count(s.maxFreezes)}. Earn one ${every(s.freezeEvery)} of streak.`,
      sub: `Or ${count(s.freezePrice)} tickets in the shop. Never money.`,
      scene: <HeldScene max={s.maxFreezes} />,
      light: room('#a98bff'),
    },
    {
      id: 'dailies',
      word: 'Dailies',
      line: 'Small goals, new at campus midnight.',
      sub: 'Each pays once, by itself.',
      scene: <DailiesScene count={s.dailies.length} />,
      light: room('#7cf29a'),
    },
    {
      id: 'back',
      word: 'Back',
      line: `Away ${days(s.comebackAfterDays)} or more? First play back pays ${count(s.comebackTickets)}.`,
      sub: `Once per time away, at most ${every(s.comebackCooldownDays)}.`,
      scene: <BackScene tickets={s.comebackTickets} />,
      light: room('#ffd635'),
    },
  ];
}

/** Invites (docs/INVITES.md): what counts, what a season's seats pay, what a new player pays, and what is never asked. */
export function inviteCards(i: platform.InvitesResponse): readonly HowCard[] {
  const { game, lifetime } = i;
  return [
    { id: 'link', word: 'Link', line: 'Send your link. A friend counts once they play.', scene: <LinkScene />, light: room('#c8ff4d') },
    ...(game
      ? [
          {
            id: 'seats',
            word: 'Seats',
            line: `${count(game.goal)} friends play ${game.name}, you get ${count(game.reward.tickets)} tickets.`,
            sub: 'New to Afterclass or not. Empties each season.',
            scene: <SeatsScene goal={game.goal} />,
            light: room('#51e9f4'),
          },
        ]
      : []),
    {
      id: 'both',
      word: 'Both',
      line: `A new player? ${count(lifetime.perFriend)} for you, ${count(lifetime.welcome)} for them.`,
      sub: 'Tickets, once they play.',
      scene: <BothScene mine={lifetime.perFriend} theirs={lifetime.welcome} />,
      light: room('#7cf29a'),
    },
    {
      id: 'private',
      word: 'Yours',
      line: 'We never see your contacts.',
      sub: 'Nothing in any game is locked behind sharing.',
      scene: <PrivateScene />,
      light: room('#a98bff'),
    },
  ];
}

/** Crews: one for every game, how its week is counted, how to be found by one, and starting one. */
export function crewCards(g: platform.GuildsResponse): readonly HowCard[] {
  return [
    { id: 'crew', word: 'Crew', line: 'One crew, the same in every game.', sub: 'Its tag goes beside your name.', scene: <CrewScene />, light: room('#ff9d5c') },
    {
      id: 'week',
      word: 'Week',
      line: `The best ${count(g.scoring.top)} count, ${count(g.scoring.memberCap)} points each at most.`,
      sub: 'So the biggest crew does not win by size.',
      scene: <WeekScene top={g.scoring.top} />,
      light: room('#51e9f4'),
    },
    {
      id: 'found',
      word: 'Found',
      line: 'Let crews find you, and one can invite you.',
      sub: 'Matched on days and games played, nothing else.',
      scene: <FoundScene />,
      light: room('#7cf29a'),
    },
    {
      id: 'start',
      word: 'Start',
      line: g.createCost > 0 ? `Or start your own for ${count(g.createCost)} tickets.` : 'Or start your own. It is free.',
      sub: 'Your name, your tag, your banner.',
      scene: <StartScene cost={g.createCost} />,
      light: room('#a98bff'),
    },
  ];
}

/** The market (docs/WORKSHOP.md §8): what is traded, what the house keeps, what listing does, and that no money is in it. */
export function marketCards(m: platform.MarketResponse): readonly HowCard[] {
  const percent = `${(m.rules.feeBps / 100).toLocaleString('en-US')}%`;
  return [
    { id: 'market', word: 'Trade', line: 'Items drawn at your school, for tickets.', sub: 'You need one to sell: draw it in the Workshop.', scene: <StallScene />, light: room('#ff9d5c') },
    {
      id: 'fee',
      word: percent,
      line: `The house keeps ${percent} of each sale.`,
      sub: `Sell at ${count(m.rules.maxPrice)} and ${count(m.rules.maxPrice - platform.marketFee(m.rules.maxPrice, m.rules.feeBps))} is yours.`,
      scene: <FeeScene share={m.rules.feeBps / 10_000} />,
      light: room('#51e9f4'),
    },
    {
      id: 'listed',
      word: 'Listed',
      line: 'You cannot wear it while it is listed.',
      sub: 'Take it down any time before it sells.',
      scene: <ListedScene />,
      light: room('#7cf29a'),
    },
    {
      id: 'cash',
      word: 'Cash',
      line: 'Tickets cannot be cashed out.',
      sub: 'They are not sold on their own either.',
      scene: <NoCashScene />,
      light: room('#ffd635'),
    },
  ];
}

/** Each how-to and the answer its numbers come from. */
export interface HowData extends GameData {
  readonly streak: platform.StreakResponse;
  readonly invite: platform.InvitesResponse;
  readonly crew: platform.GuildsResponse;
  readonly market: platform.MarketResponse;
}

export type HowId = keyof HowData;

export const TOPICS: { readonly [K in HowId]: Topic<HowData[K]> } = {
  // A streak that has not started explains itself ("play today to start one"); the how-to is for the
  // player who now has something to keep, or something a freeze could be spent on.
  streak: { title: 'How streaks work', version: 1, path: '/api/v1/streak', due: (s) => s.current > 0 || s.freezes > 0, cards: streakCards },
  // The seats and the link say the promise themselves. What counts matters once a friend has followed it.
  invite: { title: 'How invites work', version: 1, path: '/api/v1/invites', due: (i) => i.friends.length > 0, cards: inviteCards },
  // How a week is counted matters to somebody whose points are in one.
  crew: { title: 'How crews work', version: 1, path: '/api/v1/guilds', due: (g) => g.mine !== undefined, cards: crewCards },
  // Nothing to buy and nothing to sell needs no rules.
  market: { title: 'How the market works', version: 1, path: '/api/v1/market', due: (m) => m.books.length > 0 || m.sellable.length > 0, cards: marketCards },
  // A game's own first cards, at its door (game-topics.tsx).
  ...GAME_TOPICS,
};
