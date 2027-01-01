// apps/web — what Common Ground says (docs/GROUND.md §8): every sentence that is put together from what
// happened, in one place, so a test can read them all. Nobody is ever "he" or "she", and the computer is
// always the computer.
import { ground as g } from '@quad/core';

/** "6 wood", "1 food", and for the night the wolves come, "keeping watch". */
export const some = (ask: g.Ask): string => (ask.good === 'watch' ? 'keeping watch' : `${ask.n} ${ask.good}`);
export const whoOf = (p: g.Partner): string => (p.computer ? 'The computer' : p.card ? `@${p.card.handle}` : 'Somebody who has gone');
/** The same person in the middle of a sentence. */
export const whomOf = (p: g.Partner): string => (p.computer ? 'the computer' : p.card ? `@${p.card.handle}` : 'somebody who has gone');

/** What one wants of the other tonight, said at their fire and under it. */
export const askLine = (ask: g.Ask): string => (ask.good === 'watch' ? 'Keep watch with me.' : `I need ${some(ask)}.`);
export const needLine = (ask: g.Ask, p: g.Partner): string => (ask.good === 'watch' ? 'Will you keep watch tonight?' : `${whoOf(p)} needs ${some(ask)}.`);

export const PLACE_NAMES: Readonly<Record<g.Place, string>> = { woods: 'The woods', river: 'The river', den: "The bear's den", deep: 'The deep woods' };
/** What a place asks of you, in the fewest words. */
export const PLACE_LINES: Readonly<Record<g.Place, string>> = { woods: 'Easy walking', river: 'It carries you off', den: 'Lots, and a bear', deep: 'Dark all evening' };
export const mostOf = (most: g.PlaceView['most']): string => (most === 'both' ? 'Wood and food' : `Mostly ${most}`);

export const THING_NAMES: Readonly<Record<g.Thing, string>> = { sled: 'a sled', path: 'a lit path', smokehouse: 'a smokehouse', tower: 'a watchtower', dog: 'a dog' };
const BUILD_LINES: Readonly<Record<g.Build, string>> = {
  sled: 'Loads slow you half as much.', path: `${(g.PATH_TICKS * g.TICK_MS) / 1000} more seconds of light.`, smokehouse: `Every night takes ${g.SMOKED} less food.`, tower: 'Watching alone costs nothing.',
};

/** What is out of the ordinary tonight. Null on a plain day. */
export function skyLine(camp: Pick<g.CampView, 'sky' | 'wolves' | 'wolvesNext'>, me: Pick<g.Me, 'storm' | 'stormIn'>): string | null {
  if (camp.wolves) return me.storm ? 'Wolves and a storm tonight' : 'Wolves tonight';
  if (me.storm) return 'Storm tonight';
  if (camp.sky !== 'clear') return { fog: 'Fog today', wind: 'Windy today', frost: 'Cold snap', plenty: 'Plenty lying about' }[camp.sky];
  return camp.wolvesNext ? 'Wolves tomorrow' : me.stormIn === 1 ? 'Storm tomorrow' : null;
}

/** The nearest thing worth lasting for: what opens next, or your own best. Null when neither is ahead. */
export function nextLine(day: number, best: number): string | null {
  const opens = g.nextOpening(day);
  const beats = best + 1;
  // Day `n` is reached by living through n - 1 nights, which is what a best counts.
  if (best > 1 && beats >= day && (!opens || beats < opens.day)) return beats === day ? 'Tonight beats your best' : `Day ${beats} beats your best`;
  return opens ? `Day ${opens.day}: ${opens.place ? PLACE_NAMES[opens.place].toLowerCase() : THING_NAMES.tower}` : null;
}

export function visitorWords(v: g.Visitor): { readonly line: string; readonly key: string } {
  if (v.who === 'dog') return { line: 'A stray dog is hungry.', key: `Feed it ${some(v.wants)}` };
  return { line: `A trader offers ${some(v.gives)}.`, key: `Swap for ${some(v.wants)}` };
}

const MARKS: Readonly<Record<g.Mark, string>> = { kept: 'kept', part: 'kept in part', broken: 'broken', late: 'kept late' };
/** A string of lanterns, for whoever cannot see it. */
export const wordLine = (whose: string, word: readonly g.Mark[]): string => (word.length ? `${whose} last promises: ${word.map((m) => MARKS[m]).join(', ')}.` : '');

export interface OptionWords {
  readonly name: string;
  readonly line: string;
}
/** An option as its key says it. `asked` is what the other one wants today, `said` what you answered and `at` what else counts. */
export function optionWords(o: g.Option, asked: g.Ask, said: g.Answer | null, at: { readonly owes?: g.Goods | null; readonly tower?: boolean } = {}): OptionWords {
  switch (o.do) {
    case 'send': {
      const name = `Send ${some(o)}`;
      if (o.good !== asked.good) return { name, line: 'Not what they asked for.' };
      if (o.n < asked.n) return { name, line: `They asked for ${asked.n}.` };
      return { name, line: said === 'okay' ? `Keeps your word. +${g.KEPT_HEALS} health each.` : 'All they asked for.' };
    }
    case 'settle': return { name: `Pay back ${some(o)}`, line: at.owes && o.n < at.owes.n ? `You owe them ${some(at.owes)}.` : `All you owe. +${g.KEPT_HEALS} health each.` };
    case 'watch': return { name: 'Keep watch', line: `${said === 'okay' ? 'Keeps your word. ' : 'No wolf gets in. '}${at.tower ? 'Costs nothing.' : `Alone, −${g.WATCH_ALONE} health.`}` };
    case 'lean': return { name: 'Sleep at their fire', line: 'Burns their wood, not yours.' };
    case 'rest': return { name: 'Rest', line: `+${g.REST_HEALS} health.` };
    case 'chop': return { name: 'Look for more wood', line: 'Tomorrow is nearly all wood.' };
    case 'hut': return { name: 'Build a hut', line: `${g.HUT_WOOD} wood. Every night costs you both 1 less.` };
    case 'build': return { name: `Build ${THING_NAMES[o.what]}`, line: `${g.BUILDS[o.what].wood} wood. ${BUILD_LINES[o.what]}` };
    case 'share': return { name: 'Share one fire', line: 'Less wood, half from each.' };
    case 'leave': return { name: 'Take everything and go', line: `All you can carry, up to ${g.CARRY}.` };
  }
}

/** What somebody did, after their name. `yours` is how the fire they slept at is called. */
export function deedOf(o: g.Option, fire = 'your fire'): string {
  switch (o.do) {
    case 'send': return `sent ${some(o)}`;
    case 'settle': return `paid back ${some(o)}`;
    case 'watch': return 'kept watch';
    case 'lean': return `slept at ${fire}`;
    case 'rest': return 'rested';
    case 'chop': return 'went looking for more wood';
    case 'hut': return 'built a hut';
    case 'build': return `built ${THING_NAMES[o.what]}`;
    case 'share': return 'shared one fire';
    case 'leave': return 'took everything and left';
  }
}

/** This morning's news: what they told you yesterday, and what they did. */
export function morningLine(m: g.Morning, partner: g.Partner): string {
  const who = whoOf(partner);
  const deed = deedOf(m.did);
  if (m.answer === 'okay') return m.kept ? `${who} said okay, and ${deed}.` : `${who} said okay to ${some(m.asked)}, then ${deed}.`;
  const gave = m.did.do === 'send' || m.did.do === 'settle' || m.did.do === 'watch';
  return m.answer === 'no' ? `${who} said no, ${gave ? 'but' : 'and'} ${deed}.` : `${who} didn't answer, ${gave ? 'but' : 'and'} ${deed}.`;
}

/** What the wolves did in the night. Null when they did not come. */
export function wolvesLine(m: Pick<g.Morning, 'wolves' | 'mine'>): string | null {
  if (!m.wolves) return null;
  const { wood, food } = m.mine.took;
  const had = [wood ? `${wood} wood` : '', food ? `${food} food` : ''].filter(Boolean).join(' and ');
  return had ? `The wolves took ${had}.` : 'The wolves went hungry.';
}

/** What the night took that was not there. Null after a night with enough. */
export function shortLine(short: readonly g.Good[]): string | null {
  if (short.length === 0) return null;
  return short.length === 2 ? 'Not enough wood or food.' : `Not enough ${short[0]}.`;
}

export function endingLine(over: Pick<g.Over, 'ending' | 'partner'>): string {
  const them = whomOf(over.partner);
  switch (over.ending) {
    case 'died': return "You didn't make it through the night.";
    case 'left': return `You took everything and left ${them}.`;
    case 'robbed': return `${whoOf(over.partner)} took everything and left.`;
    case 'widowed': return `${whoOf(over.partner)} didn't make it. You still can.`;
    case 'moved': return `You moved on from ${them}.`;
  }
}

/** What one day of theirs was really worth, now that it can be told. */
export function truthLine(day: g.StoryDay['them']): string {
  const asked = some(day.asked);
  const sent = day.options[day.pick];
  const watch = day.asked.good === 'watch';
  const could = day.options.some((o) => (watch ? o.do === 'watch' : o.do === 'send' && o.good === day.asked.good && o.n >= day.asked.n));
  if (day.answer === 'okay') {
    if (day.kept) return watch ? 'Said okay to keeping watch. Kept it.' : `Said okay to ${asked}. Sent it.`;
    if (sent.do === 'send') return `Said okay to ${asked}. Sent ${some(sent)}.`;
    if (!day.had) return `Said okay to ${asked}. Never had it.`;
    return could ? `Said okay to ${asked}. Could have. Didn't.` : `Said okay to ${asked}. Never got the chance.`;
  }
  const word = day.answer === 'no' ? `Said no to ${asked}.` : `Didn't answer about ${asked}.`;
  if (sent.do === 'send') return `${word} Sent ${some(sent)} anyway.`;
  if (watch) return sent.do === 'watch' ? `${word} Did it anyway.` : could ? `${word} Could have.` : word;
  return could ? `${word} Could have sent it.` : day.had ? `${word} Had it.` : `${word} Didn't have it.`;
}

/** The short name of an option, for the two that lay side by side in the story. */
export function shortName(o: g.Option): string {
  switch (o.do) {
    case 'send': return some(o);
    case 'settle': return `Pay ${some(o)}`;
    case 'build': return { sled: 'Sled', path: 'Lit path', smokehouse: 'Smokehouse', tower: 'Watchtower' }[o.what];
    default: return { watch: 'Watch', lean: 'Your fire', rest: 'Rest', chop: 'More wood', hut: 'Hut', share: 'One fire', leave: 'Leave' }[o.do];
  }
}
