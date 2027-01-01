// apps/web — what Common Ground says (docs/GROUND.md §8): every sentence that is put together from what
// happened, in one place, so a test can read them all. Nobody is ever "he" or "she", and the computer is
// always the computer.
import { ground as g } from '@quad/core';

/** "6 wood", "1 food". */
export const some = ({ good, n }: g.Ask): string => `${n} ${good}`;
export const whoOf = (p: g.Partner): string => (p.computer ? 'The computer' : p.card ? `@${p.card.handle}` : 'Somebody who has gone');
/** The same person in the middle of a sentence. */
export const whomOf = (p: g.Partner): string => (p.computer ? 'the computer' : p.card ? `@${p.card.handle}` : 'somebody who has gone');

export interface OptionWords {
  readonly name: string;
  readonly line: string;
}
/** An option as its key says it. `asked` is what the other one wants today and `said` what you answered. */
export function optionWords(o: g.Option, asked: g.Ask, said: g.Answer | null): OptionWords {
  switch (o.do) {
    case 'send': {
      const name = `Send ${some(o)}`;
      if (o.good !== asked.good) return { name, line: 'Not what they asked for.' };
      if (o.n < asked.n) return { name, line: `They asked for ${asked.n}.` };
      return { name, line: said === 'okay' ? `Keeps your word. +${g.KEPT_HEALS} health each.` : 'All they asked for.' };
    }
    case 'lean': return { name: 'Sleep at their fire', line: 'Burns their wood, not yours.' };
    case 'rest': return { name: 'Rest', line: `+${g.REST_HEALS} health.` };
    case 'chop': return { name: 'Look for more wood', line: 'Tomorrow is nearly all wood.' };
    case 'hut': return { name: 'Build a hut', line: `${g.HUT_WOOD} wood. Every night costs you both 1 less.` };
    case 'share': return { name: 'Share one fire', line: 'Less wood, half from each.' };
    case 'leave': return { name: 'Take everything and go', line: `All you can carry, up to ${g.CARRY}.` };
  }
}

/** What somebody did, after their name. `yours` is how the fire they slept at is called. */
export function deedOf(o: g.Option, fire = 'your fire'): string {
  switch (o.do) {
    case 'send': return `sent ${some(o)}`;
    case 'lean': return `slept at ${fire}`;
    case 'rest': return 'rested';
    case 'chop': return 'went looking for more wood';
    case 'hut': return 'built a hut';
    case 'share': return 'shared one fire';
    case 'leave': return 'took everything and left';
  }
}

/** This morning's news: what they told you yesterday, and what they did. */
export function morningLine(m: g.Morning, partner: g.Partner): string {
  const who = whoOf(partner);
  const deed = deedOf(m.did);
  if (m.answer === 'okay') return m.kept ? `${who} said okay, and ${deed}.` : `${who} said okay to ${some(m.asked)}, then ${deed}.`;
  const gave = m.did.do === 'send';
  return m.answer === 'no' ? `${who} said no, ${gave ? 'but' : 'and'} ${deed}.` : `${who} didn't answer, ${gave ? 'but' : 'and'} ${deed}.`;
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
  const could = day.options.some((o) => o.do === 'send' && o.good === day.asked.good && o.n >= day.asked.n);
  if (day.answer === 'okay') {
    if (day.kept) return `Said okay to ${asked}. Sent it.`;
    if (sent.do === 'send') return `Said okay to ${asked}. Sent ${some(sent)}.`;
    if (!day.had) return `Said okay to ${asked}. Never had it.`;
    return could ? `Said okay to ${asked}. Could have. Didn't.` : `Said okay to ${asked}. Never got the chance.`;
  }
  const word = day.answer === 'no' ? `Said no to ${asked}.` : `Didn't answer about ${asked}.`;
  if (sent.do === 'send') return `${word} Sent ${some(sent)} anyway.`;
  return could ? `${word} Could have sent it.` : day.had ? `${word} Had it.` : `${word} Didn't have it.`;
}

/** The short name of an option, for the two that lay side by side in the story. */
export function shortName(o: g.Option): string {
  return { send: o.do === 'send' ? some(o) : '', lean: 'Your fire', rest: 'Rest', chop: 'More wood', hut: 'Hut', share: 'One fire', leave: 'Leave' }[o.do];
}
