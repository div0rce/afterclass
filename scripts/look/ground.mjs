// Afterclass — Common Ground's screens for the look check (docs/GROUND.md, docs/TESTING.md §5.3). A day is
// drawn by lot and played against somebody else, so the answers are dealt here: every state the page has,
// the same one on every run. scripts/e2e-ground.mjs plays a real day and checks what it does; this only looks.
import { LOOK } from './seed.mjs';

const BEN = { card: { handle: 'lookpal', look: LOOK, frame: null }, computer: false };
/** The longest name there is, where a name has the least room. */
const LONG = { card: { ...BEN.card, handle: 'W'.repeat(24) }, computer: false };
const COMPUTER = { card: null, computer: true };
const WOOD = { good: 'wood', n: 6 };
const SEND = { do: 'send', good: 'wood', n: 6 };

const WATCH = { good: 'watch', n: 1 };

const me = { day: 41, health: 7, huts: 1, things: [], wood: 14, food: 9, tonight: { wood: 6, food: 2 }, storm: false, stormIn: 3 };
const camp = { id: 'look', day: 6, partner: BEN, tookOver: false, step: 'gather', morning: null, places: [{ place: 'woods', most: 'wood' }, { place: 'river', most: 'food' }], went: null, sky: 'clear', wolves: false, wolvesNext: false, visitor: null, dealt: false, word: { mine: [], theirs: [] }, owed: { byMe: null, byThem: null }, haul: null, theirAsk: WOOD, answer: null, options: null, pick: null, myAsk: { good: 'food', n: 2 }, theirAnswer: null, wish: { good: 'food', n: 3 }, theyAreDone: false, mayMoveOn: false };
const at = (c, m = {}) => ({ at: 'camp', me: { ...me, ...m }, camp: { ...camp, ...c } });
const haul = { wood: 4, food: 1, back: true };
const mine = { got: { wood: 0, food: 0 }, lost: { wood: 0, food: 0 }, took: { wood: 0, food: 0 }, burned: { wood: 5, food: 2 }, short: [], change: 1, kept: false };
const side = (asked, answer, options, pick, had, kept) => ({ asked, answer, options, pick, had, kept });
const story = [
  { day: 41, them: side(WOOD, 'okay', [{ do: 'rest' }, { do: 'leave' }], 1, false, false) },
  { day: 40, them: side(WOOD, 'okay', [SEND, { do: 'rest' }], 1, true, false) },
  { day: 39, them: side({ good: 'food', n: 2 }, 'silent', [{ do: 'hut' }, { do: 'send', good: 'food', n: 2 }], 1, true, false) },
  { day: 38, them: side(WOOD, 'okay', [SEND, { do: 'share' }], 0, true, true) },
  { day: 37, them: side(WOOD, 'no', [{ do: 'chop' }, { do: 'lean' }], 0, false, false) },
].map((d) => ({ ...d, you: d.them })).reverse(); // as the server sends it, oldest first
const over = (ending, partner, more = {}) => ({ at: 'over', me, over: { ending, partner, together: 6, lasted: 41, newBest: true, story, ...more } });

export const STATES = [
  ['coming back to a run', { at: 'start', me }],
  ['the first morning, with the computer', at({ day: 1, partner: COMPUTER, places: [{ place: 'woods', most: 'both' }] }, { day: 1, health: 10, huts: 0, wood: 6, food: 6, tonight: { wood: 3, food: 2 } })],
  ['a promise broken overnight', at({ morning: { answer: 'okay', did: { do: 'rest' }, kept: false, asked: WOOD, mine: { ...mine, short: ['wood'], change: -3 }, myDeed: { do: 'rest' }, storm: false, wolves: false } }, { stormIn: 1 })],
  ['a new place, a trader, and a word that has held', at({ places: [{ place: 'den', most: 'food' }, { place: 'river', most: 'wood' }], visitor: { who: 'trader', wants: { good: 'food', n: 3 }, gives: { good: 'wood', n: 5 } }, word: { mine: ['kept', 'kept', 'late', 'kept'], theirs: ['kept', 'part', 'broken', 'kept', 'kept'] } }, { day: 5, things: ['sled', 'path'] })],
  ['a stray dog, and the deep woods', at({ places: [{ place: 'deep', most: 'wood' }, { place: 'woods', most: 'food' }], visitor: { who: 'dog', wants: { good: 'food', n: 2 } } }, { day: 12, huts: 3, things: ['sled', 'path', 'smokehouse'] })],
  ['after the wolves, a cold snap and a debt', at({ sky: 'frost', owed: { byMe: null, byThem: WOOD }, word: { mine: ['kept'], theirs: ['broken'] }, morning: { answer: 'okay', did: { do: 'rest' }, kept: false, asked: WATCH, mine: { ...mine, took: { wood: 2, food: 2 }, change: -2 }, myDeed: { do: 'lean' }, storm: false, wolves: true } })],
  ['wolves tonight, everything built', at({ step: 'answer', haul, theirAsk: WATCH, myAsk: WATCH, wolves: true, owed: { byMe: { good: 'food', n: 3 }, byThem: null }, word: { mine: ['broken'], theirs: ['kept', 'kept', 'kept'] } }, { huts: 3, things: ['sled', 'path', 'smokehouse', 'tower', 'dog'] })],
  ['keep watch or build', at({ step: 'choose', haul, answer: 'okay', theirAsk: WATCH, myAsk: WATCH, wolves: true, options: [{ do: 'watch' }, { do: 'build', what: 'smokehouse' }] }, { things: ['dog'] })],
  ['pay back what you owe', at({ step: 'choose', haul, answer: 'silent', sky: 'fog', owed: { byMe: { good: 'food', n: 3 }, byThem: null }, options: [{ do: 'settle', good: 'food', n: 3 }, { do: 'build', what: 'path' }] })],
  ['they ask', at({ step: 'answer', haul, partner: LONG })],
  ['two options', at({ step: 'choose', haul, answer: 'okay', options: [{ do: 'lean' }, { do: 'leave' }] })],
  ['two options in a storm, three huts up', at({ step: 'choose', haul, answer: 'no', options: [SEND, { do: 'share' }] }, { storm: true, huts: 3, tonight: { wood: 10, food: 4 } })],
  ['your ask', at({ step: 'ask', haul, answer: 'okay', theirAnswer: 'silent' })],
  ['waiting for them', at({ step: 'done', haul, theirAnswer: 'okay' })],
  ['waiting, with wolves tomorrow', at({ step: 'done', haul, wolvesNext: true, sky: 'wind' })],
  ['they have been gone a day', at({ step: 'done', haul, mayMoveOn: true })],
  ['they took everything', over('robbed', BEN)],
  ['the last night', { ...over('died', COMPUTER, { lasted: 1, newBest: false, story: [] }), me: null }],
];

/** An evening in each place, a moment after setting out: what it is laid out from is dealt here too. */
export const EVENINGS = [
  ['the river', { seed: 7, par: 9, woodIn100: 45, place: 'river' }, 'clear'],
  ['the bear asleep', { seed: 7, par: 9, woodIn100: 50, place: 'den' }, 'clear'],
  ['the deep woods', { seed: 7, par: 9, woodIn100: 70, place: 'deep' }, 'clear'],
  ['the woods in fog', { seed: 7, par: 6, woodIn100: 60 }, 'fog'],
];

const stopped = (page) => page.evaluate(() => {
  const still = globalThis.performance.now();
  globalThis.performance.now = () => still;
});

export const GROUND = [
  {
    path: '/ground',
    as: 'active',
    async walk({ page, settle, shoot }) {
      if ((await page.locator('.gr').count()) === 0) return; // a commit from before there was a game
      let now = STATES[0][1];
      await page.route('**/api/v1/ground', (route) => route.fulfill({ json: { open: true, now: 1, best: 41, looking: null, me: null, camp: null, over: null, ...now } }));
      for (const [name, view] of STATES) {
        now = view;
        await page.reload();
        await page.locator(view.at === 'start' ? '.gr-lobby .gr-key' : view.at === 'over' ? '.gr-verdict' : `.gr[data-step="${view.camp.step}"] .gr-turn`).waitFor({ timeout: 10000 });
        await settle(page);
        await shoot(name);
      }
      // The practice day, stopped on its first step.
      now = { at: 'start', best: 0 };
      await page.reload();
      await page.locator('.gr-lobby .gr-key:enabled').waitFor({ timeout: 10000 }); // the "?" comes with the answer, as the key does
      const how = page.getByRole('button', { name: 'How to play' });
      if (await how.count()) {
        await settle(page);
        await shoot('before a first game');
        await stopped(page);
        await how.click();
        await page.locator('.gr-aim[data-on] i').waitFor();
        await settle(page);
        await shoot('the practice day, its first step');
      }
      // The clock is stopped on the first step out, so the fish and the daylight are where they were last time.
      await page.route('**/api/v1/ground/gather', (route) => route.fulfill({ json: { clearing, day: 6 } }));
      let clearing;
      for (const [name, spec, sky] of EVENINGS) {
        clearing = spec;
        now = at({ sky, places: [{ place: spec.place ?? 'woods', most: 'both' }] });
        await page.reload();
        await page.locator('.gr-turn').waitFor({ timeout: 10000 });
        if ((await page.locator('.gr-place').count()) === 0) return; // a commit from before there were places
        await settle(page);
        await stopped(page);
        await page.locator('.gr-place').click();
        await page.locator('.gr-sun').waitFor();
        await settle(page);
        await shoot(`an evening: ${name}`);
      }
    },
  },
];
