// Afterclass — Pass It Back and Space Bus for the look check (docs/PASSBACK.md, docs/SPACEBUS.md). Like
// party.mjs, the server's answer is written here, so what is photographed is how each state is drawn. The
// page's clock is stopped: a TA on their way, a bus in the air and a burst all last less than a second. That
// the real server gives these states is walked by scripts/e2e-phones.mjs.
import { LOOK } from './seed.mjs';

export const CODE = 'ZZZZ';
export const NOW = Date.UTC(2027, 0, 8, 2);
const WIDE = 1000;
const TALL = 1500;
export const LONG = 'W'.repeat(24);
export const PEOPLE = ['lookactive', LONG, 'lookpal', 'lookmate', 'lookfive', 'looksix', 'lookseven', 'lookeight', 'looknine', 'lookten', 'lookeleven', 'looktwelve'];
const member = (handle) => ({ handle, card: { handle, look: LOOK }, host: handle === 'lookactive', here: true, playing: true });

export const room = (count, id, view, more = {}) => ({
  code: CODE, seq: NOW, now: NOW, you: { handle: 'lookactive', host: true, playing: view?.you !== null }, members: PEOPLE.slice(0, count).map(member), room: 12,
  games: [{ id: 'passback', minPlayers: 4, maxPlayers: 8 }, { id: 'spacebus', minPlayers: 2, maxPlayers: 8 }], game: view ? { id, n: 1, deadline: null, view } : null, last: null, ...more,
});
export const after = (count, gameId, together, ending) => room(count, gameId, null, { last: { gameId, n: 1, together, ending, results: PEOPLE.slice(0, count).map((handle) => ({ handle, score: 2, place: 1 })) } });

// ---- Pass It Back --------------------------------------------------------------------------------------
const QUESTIONS = ['How many sides does a hexagon have?', 'What is 12 times 12?', 'Which planet is the biggest?', 'What does DNA stand for?', 'What is the capital of Australia?', 'Who wrote Beloved?', 'What is the derivative of x squared?', 'What year did the Berlin Wall fall?', 'Solve for x: 3x + 7 = 22.', 'What is the powerhouse of the cell?'];
const slip = (id, kind, more = {}) => ({ id, kind, under: false, ...more });
const note = (id, q, letter, more) => slip(id, 'note', { q, letter, ...more });
const EDGES = [{ way: 'right', handle: LONG, dark: false }, { way: 'down', handle: 'lookfive', dark: false }];
function exam(count, you, more = {}) {
  return room(count, 'passback', {
    phase: 'exam', endsAt: NOW + 142_000, seats: PEOPLE.slice(0, count).map((handle) => ({ handle, dark: false, caught: false })), passed: null, votes: 0, questions: QUESTIONS, ...more,
    you: you && { brain: 3, role: 'cheater', left: 0, strikes: 0, caught: false, paper: ['A', null, 'C', null, null, null, null, null, null, null], ways: [['head'], ['head'], ['head'], ['head'], ['head'], [], [], [], [], []], work: null, things: [], edges: EDGES, tas: [], gift: null, vote: null, ...you },
  });
}
const TA = (more) => ({ id: 1, at: NOW - 400, from: 'right', ...more });
const HAND = [slip(1, 'sheet'), note(2, 6, 'B'), slip(3, 'phone')];
const SHEET_WAYS = [['head'], ['head'], ['head'], ['head'], ['head'], ['sheet'], ['phone'], ['sheet'], [], ['phone']];
const passbackScreens = [
  ['seats dealt', () => exam(8, {}, { phase: 'ready', endsAt: NOW + 5_000 })],
  ['seats dealt to four', () => exam(4, { brain: 1 }, { phase: 'ready', endsAt: NOW + 5_000 })],
  ['a clean desk', () => exam(4, { paper: Array(10).fill(null), edges: [EDGES[0], { ...EDGES[1], handle: 'lookpal' }] })],
  ['the sheet, a note and the phone', () => exam(8, { paper: ['A', 'D', 'C', 'B', null, null, null, null, null, null], ways: SHEET_WAYS, things: HAND })],
  ['a full desk in the back row', () => exam(8, { things: [...HAND, note(4, 8, 'D')], ways: SHEET_WAYS, edges: [{ way: 'up', handle: 'lookactive', dark: false }, { way: 'left', handle: LONG, dark: true }, { way: 'right', handle: 'lookmate', dark: false }] })],
  ['a TA on the way', () => exam(8, { things: HAND, ways: SHEET_WAYS, tas: [TA({ at: NOW + 900 })] })],
  ['a TA on your phone', () => exam(8, { things: HAND, ways: SHEET_WAYS, tas: [TA()] })],
  ['two TAs and it is hidden', () => exam(8, { things: HAND.map((t) => ({ ...t, under: true })), tas: [TA(), TA({ id: 2, from: 'left' })] })],
  ['out', () => exam(8, { strikes: 2, caught: true, things: [note(2, 6, 'B')] })],
  ['voting', () => exam(8, { vote: 2 }, { phase: 'vote', passed: true, votes: 5, endsAt: NOW + 12_000 })],
  ['watching', () => exam(8, null)],
];
const sitter = (handle, role, right, more = {}) => ({ handle, role, brain: 3, right, caught: false, votes: 0, ...more });
const passbackEnds = [
  ['the row passed', () => after(8, 'passback', false, { passed: true, calledOff: false, sitters: ['cheater', 'snitch', 'cheater', 'friend', 'cheater', 'saboteur', 'cheater', 'cheater'].map((role, i) => sitter(PEOPLE[i], role, 9 - (i % 3), { caught: i === 4, votes: i === 1 ? 5 : 0 })) })],
  ['called off', () => after(4, 'passback', false, { passed: false, calledOff: true, sitters: PEOPLE.slice(0, 4).map((h, i) => sitter(h, 'cheater', 3, { caught: i < 2 })) })],
];

// ---- Space Bus -----------------------------------------------------------------------------------------
function sky(count, more = {}, { you = 0, pilots = PEOPLE.slice(0, count), at = {} } = {}) {
  const windows = count;
  const cols = Math.ceil(windows / 2);
  const buses = pilots.map((p, i) => {
    const back = i >= cols;
    const home = { x: (i % cols) * WIDE + WIDE / 2, y: (back ? TALL : 0) + TALL / 2 };
    return { team: back ? 1 : 0, home, ...home, cpu: p === null, h: back ? 24 : 8, want: back ? 24 : 8, go: false, hits: 0, out: 0, safe: 0, shield: 0, triple: 0, reload: NOW + 9_000, tow: null, knockouts: 0, ...at[i] };
  });
  return room(count, 'spacebus', { you, pilots, sky: { phase: 'fly', at: NOW, ends: NOW + 64_000, windows, buses, shots: [], boxes: [], nextId: 9, nextBoxAt: NOW + 60_000, points: [3, 2], last: null, ...more } });
}
const shot = (id, by, x, y, h) => ({ id, by, x, y, h, until: NOW + 500 });
const box = (id, kind, x, y) => ({ id, kind, x, y, dx: 0 });
const spacebusScreens = [
  ['before take off', () => sky(7, { phase: 'ready', ends: NOW + 3_000, points: [0, 0] }, { pilots: [...PEOPLE.slice(0, 7), null] })],
  ['two phones', () => sky(2)],
  ['a fight on your phone', () => sky(8, { shots: [shot(1, 0, 560, 560, 4), shot(2, 0, 640, 640, 4), shot(3, 4, 420, 980, 24)], boxes: [box(5, 'triple', 200, 1180), box(6, 'shield', 820, 260)] }, { at: { 0: { x: 430, y: 430, h: 4, go: true, hits: 1, shield: 2, triple: NOW + 4_000 }, 1: { x: 800, y: 800, h: 18, hits: 2 }, 4: { x: 400, y: 1200 } } })],
  ['the tow cable', () => sky(4, { boxes: [box(7, 'tow', 700, 1200)] }, { at: { 0: { x: 300, y: 500, tow: { x: 700, y: 1000, until: NOW + 900 } }, 2: { x: 700, y: 1000, safe: NOW + 900 } } })],
  ['your bus on the next phone', () => sky(4, {}, { at: { 0: { x: 1400, y: 700, h: 0, go: true } } })],
  ['knocked out', () => sky(4, {}, { at: { 0: { x: 500, y: 700, out: NOW + 4_800, hits: 3 }, 2: { x: 520, y: 1200, knockouts: 1 } } })],
  ['watching', () => sky(3, {}, { you: null, pilots: [...PEOPLE.slice(0, 3), null] })],
];
const pilot = (handle, team, knockouts) => ({ handle, team, knockouts });
const spacebusEnds = [
  ['front row wins', () => after(5, 'spacebus', false, { points: [7, 4], pilots: [pilot('lookactive', 0, 4), pilot(LONG, 0, 3), pilot('lookpal', 0, 0), pilot('lookmate', 1, 2), pilot('lookfive', 1, 1), pilot(null, 1, 1)] })],
  ['a tie', () => after(2, 'spacebus', false, { points: [3, 3], pilots: [pilot('lookactive', 0, 3), pilot(LONG, 1, 3)] })],
];

export const flow = (game, drawn, screens, more) => ({
  path: `/party/${CODE}`,
  as: 'active',
  async walk({ page, settle, shoot }) {
    let now = screens[0][1];
    await page.clock.setFixedTime(NOW);
    await page.route(`**/api/v1/party/rooms/${CODE}`, (route) => route.fulfill({ json: { in: true, room: now() } }));
    // The live stream stays open and says nothing, so the picture on the page is the one it read.
    await page.route(`**/api/v1/party/rooms/${CODE}/stream`, () => {});
    for (const [name, picture] of screens) {
      now = picture;
      await page.reload();
      if (!(await page.locator(drawn).first().waitFor({ timeout: 10000 }).then(() => true, () => false))) {
        // A commit from before the game: its page says it needs a newer one, or has no rooms at all.
        if (name === screens[0][0]) return;
        throw new Error(`"${game}: ${name}" was not drawn`);
      }
      await settle(page);
      await shoot(`${game}, ${name}`);
      await more?.[name]?.({ page, settle, shoot });
    }
  },
});

export const PHONES = [
  flow('Pass It Back', '.psb, .psb-end', [...passbackScreens, ...passbackEnds], {
    'a clean desk': async ({ page, settle, shoot }) => {
      await page.getByRole('button', { name: 'Seats' }).click();
      await settle(page);
      await shoot('Pass It Back, the seats');
      await page.getByRole('button', { name: 'Hold to see who you are' }).focus();
      await page.keyboard.down('Enter');
      await settle(page);
      await shoot('Pass It Back, who you are');
      await page.keyboard.up('Enter');
    },
  }),
  flow('Space Bus', '.spb, .spb-end', [...spacebusScreens, ...spacebusEnds]),
];
