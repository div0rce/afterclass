// @quad/core — the date on the bus (docs/VALENTINE.md §3a): day 10 of Valentine, one ride written from two
// seats. In one seat you get on last and they are already there; in the other you are already there and they
// get on last. What one seat does to the other's glove, phone or headphones, the other has done to theirs.
//
// Both seats are one script of eight moments. A moment is a card of the bank, and each thing a player can
// do in it is a meaning ("close the gap") said twice, once for each seat. The place of a meaning in its
// moment is the option the engine compares, so the same choice is the same answer whichever seat it was
// made from, and the engine knows nothing about seats.
//
// Pure: the page plays a ride, the server checks and stores the first one, and both read this file.
import type { Card } from './index.js';

export type Seat = 'on' | 'sat';
export const SEATS: readonly Seat[] = ['on', 'sat'];

/** How the person across takes what you just did. `look` is before you have done anything. */
export type Mood = 'look' | 'smile' | 'grin' | 'laugh' | 'shy' | 'surprise' | 'flat' | 'smirk';

/** One thing to do, as one seat sees it: the key, and what happens next. */
export interface Act {
  readonly say: string;
  readonly then: string;
}

export interface Choice {
  /** What it means, the same from either seat. */
  readonly means: string;
  /** The neutral wording a match is shown when both picked it (`bothLines`). */
  readonly told: string;
  readonly mood: Mood;
  /** 1 when it reaches out to them, 0 when it holds back. Neither is wrong: it decides only how the ride can end. */
  readonly warm: 0 | 1;
  readonly on: Act;
  readonly sat: Act;
}

export interface Moment {
  /** The bank's card this moment answers. */
  readonly card: string;
  /** The neutral wording of the moment, for the bank. Empty for the day's survey card, which is asked as it always was. */
  readonly told: string;
  readonly on: string;
  readonly sat: string;
  readonly choices: readonly Choice[];
}

const act = (say: string, then = ''): Act => ({ say, then });

export const MOMENTS: readonly Moment[] = [
  {
    // The day's survey card. A player who never rides answers the same card in the short survey, in its own words.
    card: 'tempo',
    told: '',
    on: 'Doors close. You look up. So do they.',
    sat: 'The last one on sits across from you. You look up. So do they.',
    choices: [
      { means: 'calm', told: 'Calm and steady', mood: 'smile', warm: 1, on: act('Hold the look', 'They don’t look away either.'), sat: act('Hold the look', 'Neither of you blinks.') },
      { means: 'loud', told: 'Wild and loud', mood: 'laugh', warm: 1, on: act('Pull a face', 'They snort. Half the bus turns around.'), sat: act('Pull a face', 'They pull a worse one.') },
    ],
  },
  {
    card: 'ride-seat',
    told: 'A seat opens up beside you two.',
    on: 'The seat next to them opens up.',
    sat: 'The seat next to you opens up. They saw it too.',
    choices: [
      { means: 'close', told: 'Close the gap', mood: 'shy', warm: 1, on: act('Slide over', 'They move their bag before you ask.'), sat: act('Pat the seat', 'They cross the aisle in one step.') },
      { means: 'stay', told: 'Stay put', mood: 'smirk', warm: 0, on: act('Stay here', 'The view is better from here.'), sat: act('Leave it', 'They stay put. Still looking.') },
    ],
  },
  {
    card: 'ride-music',
    told: 'One of you has headphones on.',
    on: 'Their headphones are on. One side is slipping off.',
    sat: 'Your headphones are on. They’re watching your foot tap.',
    choices: [
      { means: 'talk', told: 'Start talking', mood: 'surprise', warm: 1, on: act('Say hi', 'They take them off. All the way off.'), sat: act('Take them off', '“Hi.” “Hi.” Good start.') },
      { means: 'share', told: 'Share the song', mood: 'grin', warm: 1, on: act('Ask for a listen', 'You both know every word.'), sat: act('Hold one side out', 'You both know every word.') },
      { means: 'quiet', told: 'Let it play', mood: 'smile', warm: 0, on: act('Let them listen', 'Their foot taps. Now yours does.'), sat: act('Keep listening', 'Their foot starts tapping too.') },
    ],
  },
  {
    card: 'ride-turn',
    told: 'The bus takes a turn way too fast.',
    on: 'The bus takes the turn way too fast.',
    sat: 'Hard turn. The whole bus leans.',
    choices: [
      { means: 'hold', told: 'Hold on', mood: 'smile', warm: 0, on: act('Grab the pole', 'They grab the same one.'), sat: act('Grab the pole', 'They grab the same one.') },
      { means: 'fall', told: 'Let it throw you', mood: 'laugh', warm: 1, on: act('Let it throw you', 'You land right next to them.'), sat: act('Let it throw you', 'You land right next to them.') },
    ],
  },
  {
    card: 'ride-drop',
    told: 'A glove gets dropped.',
    on: 'They drop a glove. It lands on your shoe.',
    sat: 'You drop a glove. It lands on their shoe.',
    choices: [
      { means: 'sweet', told: 'Be sweet about it', mood: 'shy', warm: 1, on: act('Hand it back', '“You just saved my whole hand.”'), sat: act('Say thank you', 'They hold it open so you can slip it on.') },
      { means: 'tease', told: 'Tease a little', mood: 'laugh', warm: 1, on: act('Try it on', '“Keep it. Looks better on you.”'), sat: act('“Finders keepers?”', 'It’s already on their hand.') },
      { means: 'quiet', told: 'Get shy', mood: 'smile', warm: 0, on: act('Nudge it over', 'They pick it up, smiling at the floor.'), sat: act('Grab it, look down', 'They noticed. They’re smiling.') },
    ],
  },
  {
    card: 'ride-call',
    told: 'A friend calls. Terrible timing.',
    on: 'Their phone rings. It’s a friend. They look at you.',
    sat: 'Your phone rings. It’s a friend. Terrible timing.',
    choices: [
      { means: 'ring', told: 'Let it ring', mood: 'grin', warm: 1, on: act('Shake your head', 'They flip the phone over.'), sat: act('Let it ring', 'Six rings. Neither of you looks at it.') },
      { means: 'take', told: 'Take the call', mood: 'smile', warm: 0, on: act('“Take it”', '“Can’t talk. Tell you later.” Tell them what?'), sat: act('Pick up', '“Can’t talk. Tell you later.” They heard that.') },
      { means: 'both', told: 'Bring the friend in', mood: 'laugh', warm: 1, on: act('Wave at the screen', '“WHO is that?” says the phone.'), sat: act('Turn the camera', 'Your friend screams. They wave.') },
    ],
  },
  {
    card: 'ride-stop',
    told: 'The bus stops. This might be it.',
    on: 'The bus stops. They half stand up. Is this theirs?',
    sat: 'The bus stops. This is sort of your stop.',
    choices: [
      { means: 'ask', told: 'Ask out loud', mood: 'grin', warm: 1, on: act('“Is this you?”', '“It was.” They sit back down.'), sat: act('“Is this you?”', '“Not if it isn’t you.”') },
      { means: 'hint', told: 'Stall a little', mood: 'smirk', warm: 1, on: act('Tie your shoe, slowly', 'They wait. The doors close.'), sat: act('Tie your shoe, slowly', '“You’ll miss it.” They don’t move either.') },
      { means: 'wait', told: 'Say nothing and hope', mood: 'shy', warm: 0, on: act('Say nothing. Hope.', 'The doors close. They’re still here.'), sat: act('Say nothing. Hope.', 'The doors close. You’re both still here.') },
    ],
  },
  {
    card: 'ride-last',
    told: 'Ten seconds left.',
    on: 'Ten seconds to your stop.',
    sat: 'Ten seconds to your stop. They know it.',
    choices: [
      { means: 'number', told: 'Swap numbers', mood: 'grin', warm: 1, on: act('Swap numbers'), sat: act('Swap numbers') },
      { means: 'together', told: 'Get off together', mood: 'surprise', warm: 1, on: act('“Get off with me?”'), sat: act('“Get off with me?”') },
      { means: 'wave', told: 'Wave goodbye', mood: 'smile', warm: 0, on: act('Wave goodbye'), sat: act('Wave goodbye') },
      { means: 'past', told: 'Ride past the stop', mood: 'laugh', warm: 1, on: act('Ride past it'), sat: act('Ride past it') },
    ],
  },
];

/** The ride's cards as the bank holds them: what the engine compares and what a match is shown. */
export const RIDE_CARDS: readonly Card[] = MOMENTS.map((m) => ({ id: m.card, prompt: m.told, options: m.choices.map((c) => c.told) }));
/** The cards only a ride can answer: every one but the day's survey card. */
export const RIDE_ONLY: readonly string[] = RIDE_CARDS.slice(1).map((c) => c.id);

/** The option of a moment that means `means`: the same number from either seat. -1 for a meaning it does not have. */
export const optionOf = (moment: Moment, means: string): number => moment.choices.findIndex((c) => c.means === means);

export type Ending = 'together' | 'number' | 'wave' | 'missed';
export interface Ended {
  readonly ending: Ending;
  readonly line: string;
  /** What decided it, in a sentence. */
  readonly why: string;
}

/** How many of the seven moments before the last reached out, for them to get off with you, and to hand over a number. */
export const TOGETHER_AT = 5;
export const NUMBER_AT = 3;

const ENDED: Readonly<Record<Ending, readonly [line: string, why: string]>> = {
  together: ['You got off together.', 'Neither of you knows where you’re going.'],
  number: ['You got a number.', 'It’s already buzzing.'],
  wave: ['A wave through the window.', 'Same bus tomorrow.'],
  missed: ['You missed your stop.', 'So did they.'],
};

/**
 * How a ride ends: what the last moment asked for, given by what came before it. Waving and riding past
 * are always granted. A ride is an option a moment, in order; null for anything else.
 */
export function endOf(picks: readonly number[]): Ended | null {
  if (!isRide(picks)) return null;
  const asked = MOMENTS[MOMENTS.length - 1]!.choices[picks[picks.length - 1]!]!.means;
  const warm = picks.slice(0, -1).reduce((sum, option, i) => sum + MOMENTS[i]!.choices[option]!.warm, 0);
  const ended = (ending: Ending, why = ENDED[ending][1]): Ended => ({ ending, line: ENDED[ending][0], why });
  if (asked === 'past') return ended('missed');
  if (asked === 'wave') return ended('wave');
  if (warm < NUMBER_AT) return ended('wave', 'You asked at the doors. The doors were faster.');
  if (asked === 'together' && warm < TOGETHER_AT) return ended('number', '“I have class. But here.”');
  return ended(asked === 'together' ? 'together' : 'number');
}

/** Whether a whole ride was sent: one real option for each moment, in order. */
export function isRide(picks: unknown): picks is readonly number[] {
  return Array.isArray(picks) && picks.length === MOMENTS.length && MOMENTS.every((m, i) => Number.isInteger(picks[i]) && picks[i] >= 0 && picks[i] < m.choices.length);
}

/** A ride as the answers it gives, by card. */
export const rideAnswers = (picks: readonly number[]): Readonly<Record<string, number>> => Object.fromEntries(MOMENTS.map((m, i) => [m.card, picks[i]!]));

/** Whether a player has had the ride that counts. The day's survey card alone is not one. */
export const ridden = (answers: Readonly<Record<string, number>>): boolean => RIDE_ONLY.some((id) => id in answers);

/** Which seat a player's first ride is in: half of them each, the same every time they ask, and decided by nothing else about them. */
export function seatOf(userId: string, season: number): Seat {
  let h = 0x811c9dc5;
  for (const c of `${season}:${userId}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  // Stirred once more: on its own this hash leans to one side for ids that differ only at the end.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) & 1) === 0 ? 'on' : 'sat';
}
export const otherSeat = (seat: Seat): Seat => (seat === 'on' ? 'sat' : 'on');
