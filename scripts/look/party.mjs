// Afterclass — a party room and Order Up in it, for the look check (docs/PARTY.md, docs/KITCHEN.md). A room
// needs several phones and a kitchen never stands still, so the server's answer is written here: what is
// photographed is how each state is drawn. That the real server gives these, and that a game can be played
// through, is walked by scripts/e2e-party.mjs.
import { LOOK } from './seed.mjs';
import { askedFirst } from './in-play.mjs';

const CODE = 'ZZZZ';
/** What the room calls itself in every picture: the widest letters a code can have. */
const WIDE = 'WMWM';
const person = (handle, more = {}) => ({ handle, card: { handle, look: LOOK }, host: false, here: true, playing: true, ...more });
const MEMBERS = [person('lookactive', { host: true }), person('W'.repeat(24)), person('lookpal', { here: false }), person('lookmate')];
const ENDING = { gameId: 'kitchen', n: 1, together: true, results: MEMBERS.map((m) => ({ handle: m.handle, score: 1350, place: 1 })), ending: { round: 4, served: 11, walked: ['deluxe', 'float', 'combo'], closed: true } };
/** A game that draws no ending of its own gets the list of who came where, here with the longest name there is. */
const PLACES = { gameId: 'plain', n: 1, together: false, results: MEMBERS.map((m, i) => ({ handle: m.handle, score: 1000 - i * 50, place: i + 1 })), ending: null };
const edge = (way, handle, station, dark = false) => ({ way, handle, stations: [station], dark });
const food = (id, part, state) => ({ id, part, state });

const YOU = {
  stations: ['board'],
  edges: [edge('up', 'lookpal', 'window', true), edge('right', 'W'.repeat(24), 'grill'), edge('left', 'lookmate', 'fryer')],
  crates: ['patty', 'fries'], counter: [food(1, 'tomato', 'raw'), food(2, 'fries', 'ready'), food(3, 'toast', 'burnt'), food(4, 'scoop', 'ready')], tool: [{ ...food(5, 'lettuce', 'raw'), since: 1 }], plate: [], orders: [], fire: null,
};
/** One picture of the room as the server would send it now. The orders have hours left, so nothing runs out while it is photographed. */
function room(game, last = null, you = { host: true, playing: true }) {
  const now = Date.now();
  const at = (ms) => now + ms;
  const order = (id, dish) => ({ id, dish, at: at(-3_600_000), until: at(3_600_000) });
  const view = game && {
    phase: 'cook', round: 2, endsAt: at(119_000), problem: 'fire', score: 450, served: 4, walkouts: 1, lightsUntil: 0, said: null, ...game,
    you: game.you === null ? null : { ...YOU, ...game.you, orders: (game.you?.orders ?? []).map((dish, i) => order(i + 1, dish)) },
  };
  return { code: WIDE, seq: now, now, you: { handle: 'lookactive', ...you }, members: MEMBERS, room: 12, games: [{ id: 'kitchen', minPlayers: 2, maxPlayers: 8 }], game: view ? { id: 'kitchen', n: 2, deadline: null, view } : null, last };
}

const FULL = Array.from({ length: 12 }, (_, i) => person(i % 2 ? `${'W'.repeat(22)}${10 + i}` : i ? `lookperson${10 + i}` : 'lookactive', { host: i === 0 }));

const SCREENS = [
  ['a room of four', () => room(null)],
  ['a room of six', () => ({ ...room(null), members: FULL.slice(0, 6) })],
  ['a full room', () => ({ ...room(null), members: FULL })],
  ['after a night', () => room(null, ENDING)],
  ['who came where', () => room(null, PLACES)],
  ['your station', () => room({ phase: 'ready', round: 1, you: { counter: [], tool: [] } })],
  ['the board in play', () => room({ you: { orders: ['deluxe', 'float'] } })],
  ['six orders at once', () => room({ round: 5, you: { counter: [], tool: [], orders: ['deluxe', 'combo', 'melt', 'basket', 'salad', 'treat'] } })],
  ['the window', () => room({ you: { stations: ['window'], tool: [], counter: [food(1, 'tomato', 'ready')], plate: [food(6, 'patty', 'ready'), food(7, 'lettuce', 'ready')], crates: ['patty'] } })],
  ['two stations on one phone', () => room({ round: 1, you: { stations: ['board', 'window'], edges: [edge('up', 'lookpal', 'grill')], tool: [], counter: [], crates: ['patty', 'toast'] } })],
  ...['grill', 'fryer', 'drinks', 'cold'].map((station) => [`the ${station}`, () => room({ you: { stations: [station], tool: [], counter: [] } })]),
  ['a fire', () => room({ you: { stations: ['fryer'], tool: [], counter: [], fire: 'fryer' } })],
  ['lights out', () => room({ round: 3, lightsUntil: Date.now() + 3_600_000, you: { orders: ['melt'] } })],
  ...[1, 2, 3, 4].map((round) => [`after round ${round}`, () => room({ phase: 'rest', round, you: { counter: [], tool: [] } })]),
  ['watching', () => room({ you: null }, null, { host: false, playing: false })],
];

/** On the smallest phone too: every phone lies on its seat, no name runs off the screen or onto another, and no letter of the room's code spills out of its tile or its dialog, and no picture on a ticket is cut, since an order nobody can read whole cannot be made. */
async function allWhole(page, name) {
  const size = page.viewportSize();
  for (const viewport of [{ width: 320, height: 568 }, size]) {
    await page.setViewportSize(viewport);
    const off = await page.locator('.pty-handle').evaluateAll((names) => names.filter((name) => name.getBoundingClientRect().left < 0 || name.getBoundingClientRect().right > globalThis.innerWidth).map((name) => `${name.textContent} (${Math.round(name.getBoundingClientRect().left)} to ${Math.round(name.getBoundingClientRect().right)})`));
    if (off.length) throw new Error(`"${name}" at ${viewport.width} px runs off the screen with ${off.join(', ')}`);
    const askew = await page.locator('.pty-seat .pty-phone').evaluateAll((phones) => phones.filter((phone) => {
      const [lies, seat] = [phone.getBoundingClientRect(), phone.closest('.pty-seat').getBoundingClientRect()];
      return Math.abs(lies.left + lies.width / 2 - seat.left) > 2;
    }).length);
    if (askew) throw new Error(`"${name}" at ${viewport.width} px has ${askew} phones beside their seats`);
    const over = await page.locator('.pty-handle').evaluateAll((names) => {
      const boxes = names.map((each) => each.getBoundingClientRect());
      return names.filter((_, i) => boxes.some((b, j) => j > i && Math.min(b.right, boxes[i].right) - Math.max(b.left, boxes[i].left) > 1 && Math.min(b.bottom, boxes[i].bottom) - Math.max(b.top, boxes[i].top) > 1)).map((each) => each.textContent);
    });
    if (over.length) throw new Error(`"${name}" at ${viewport.width} px has names on top of each other: ${over.join(', ')}`);
    const spilt = await page.locator('.pty-code:visible').evaluateAll((codes) => codes.filter((code) => {
      const room = (code.closest('dialog') ?? code.parentElement).getBoundingClientRect();
      return code.scrollWidth > code.clientWidth || [...code.children].some((tile) => tile.scrollWidth > tile.clientWidth || tile.getBoundingClientRect().left < room.left || tile.getBoundingClientRect().right > room.right);
    }).length);
    if (spilt) throw new Error(`"${name}" at ${viewport.width} px spills the room's code`);
    const cut = await page.locator('.kt-ticket').evaluateAll((tickets) =>
      tickets.filter((ticket) => {
        const wait = ticket.querySelector('.kt-wait').getBoundingClientRect();
        const own = ticket.getBoundingClientRect();
        return [...ticket.querySelectorAll('.kt-food')].some((food) => {
          const box = food.getBoundingClientRect();
          return box.width < 12 || box.bottom > wait.top + 1 || box.left < own.left - 1 || box.right > own.right + 1;
        });
      }).map((ticket) => ticket.querySelector('b').textContent),
    );
    if (cut.length) throw new Error(`"${name}" at ${viewport.width} px cuts a picture on ${cut.join(', ')}`);
  }
}

export const PARTY = [
  {
    path: `/party/${CODE}`,
    as: 'active',
    async walk({ page, settle, shoot }) {
      let now = SCREENS[0][1];
      await page.route(`**/api/v1/party/rooms/${CODE}`, (route) => route.fulfill({ json: { in: true, room: now() } }));
      // The live stream stays open and says nothing, so the picture on the page is the one it read.
      await page.route(`**/api/v1/party/rooms/${CODE}/stream`, () => {});
      for (const [name, picture] of SCREENS) {
        now = picture;
        await page.reload();
        const drawn = page.locator(picture().game ? '.kt' : '.pty-qr');
        if (!(await drawn.waitFor({ timeout: 10000 }).then(() => true, () => false))) {
          if (name === SCREENS[0][0]) return; // a commit from before there were rooms
          throw new Error(`"${name}" was not drawn`);
        }
        await settle(page);
        await allWhole(page, name);
        await shoot(name);
        if (name !== SCREENS[0][0]) continue;
        await page.locator('button:has(.pty-qr), button.pty-qr').first().click();
        await page.locator('dialog.pty-sheet[open]').waitFor();
        await settle(page);
        await allWhole(page, 'the code, big');
        await shoot('the code, big');
      }
      await page.getByRole('button', { name: 'Menu' }).click();
      await settle(page);
      await allWhole(page, 'the menu in a game');
      await shoot('the menu in a game');
      // "Leave" asks first, over the menu it is on, and says what it costs (docs/FRONTEND.md §9h).
      await askedFirst({ page, settle, shoot }, page.locator('dialog.pty-ask[open]').getByRole('button', { name: 'Leave', exact: true }), 'leaving a game, asked first');
    },
  },
];
