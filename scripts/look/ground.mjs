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

const me = { day: 41, health: 7, huts: 1, wood: 14, food: 9, tonight: { wood: 6, food: 2 }, storm: false, stormIn: 3 };
const camp = { id: 'look', day: 6, partner: BEN, tookOver: false, step: 'gather', morning: null, haul: null, theirAsk: WOOD, answer: null, options: null, pick: null, myAsk: { good: 'food', n: 2 }, theirAnswer: null, wish: { good: 'food', n: 3 }, theyAreDone: false, mayMoveOn: false };
const at = (c, m = {}) => ({ at: 'camp', me: { ...me, ...m }, camp: { ...camp, ...c } });
const haul = { wood: 4, food: 1, back: true };
const mine = { got: { wood: 0, food: 0 }, lost: { wood: 0, food: 0 }, burned: { wood: 5, food: 2 }, short: [], change: 1, kept: false };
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
  ['the first morning, with the computer', at({ day: 1, partner: COMPUTER }, { day: 1, health: 10, huts: 0, wood: 6, food: 6, tonight: { wood: 3, food: 2 } })],
  ['a promise broken overnight', at({ morning: { answer: 'okay', did: { do: 'rest' }, kept: false, asked: WOOD, mine: { ...mine, short: ['wood'], change: -3 }, myDeed: { do: 'rest' }, storm: false } }, { stormIn: 1 })],
  ['they ask', at({ step: 'answer', haul, partner: LONG })],
  ['two options', at({ step: 'choose', haul, answer: 'okay', options: [{ do: 'lean' }, { do: 'leave' }] })],
  ['two options in a storm, three huts up', at({ step: 'choose', haul, answer: 'no', options: [SEND, { do: 'share' }] }, { storm: true, huts: 3, tonight: { wood: 10, food: 4 } })],
  ['your ask', at({ step: 'ask', haul, answer: 'okay', theirAnswer: 'silent' })],
  ['waiting for them', at({ step: 'done', haul, theirAnswer: 'okay' })],
  ['they have been gone a day', at({ step: 'done', haul, mayMoveOn: true })],
  ['they took everything', over('robbed', BEN)],
  ['the last night', { ...over('died', COMPUTER, { lasted: 1, newBest: false, story: [] }), me: null }],
];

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
    },
  },
];
