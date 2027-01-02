// Afterclass — every page fits its screen (docs/TESTING.md §5.2). Walks every page the web app has, at a
// phone, a tablet and a desktop width, signed out and signed in, plus each step of first run, and runs
// the layout audit (scripts/layout-audit.mjs) on each: nothing scrolls sideways, nothing a player reads
// or presses is off the screen, no text runs out of its box, and no two pieces of text overlap. It also
// checks that every picture a page asks for arrives as a picture.
// Each page is also read the way Messages reads a pasted link (scripts/unfurl-audit.mjs): it has to
// come back as a rich bubble, with a large picture that loads, an icon and a title of its own.
// Each page goes by its own name in the browser's tab, never by the homepage's.
// On a phone it also checks that no page is a dead end: each one is a lit tab or carries a back key in the
// bottom left corner, and signed in that key is pressed and has to leave the page.
// And no page is an island: every way in that scripts/ways-in.mjs writes down is looked for on the page it
// stands on, after pressing what the list says is pressed, and one that always stands has to be there.
//
// The list of pages is read from apps/web/src/app, so a new page is walked the day it is added. A page
// with a `[part]` in its path needs an entry in PARTS below; without one this script fails and says so.
//
// Every page is also opened with its answers held back: it has to show the shape of what is coming, and
// nothing already there may move when they land.
//
// The arcade is held to more than fitting (docs/FRONTEND.md §3, the arcade row): the week's game, the
// line under it and both rows of covers in one laptop view, its key above the tab bar on a phone, art
// that the card never covers, a shelf with no row left short, and somebody on the stage always: the
// player's own character, or a visitor's stand-in (ADR-0066). Those are checked at the end, as a visitor,
// as a player with nothing to be told, as a player with each note the character can say from the stage
// (Quad Pulse adds its list of places), as a returning player whose account is still being read, and with
// another game on top than Quad (AFTERCLASS_GAMES_FILE, scripts/e2e-games-file.mjs).
//
// It needs the same LOCAL, non-production stack as scripts/e2e-platform.mjs:
//
//   E2E_URL=http://afterclass.localhost:3163 E2E_API_LOG=api.log AFTERCLASS_GAMES_FILE=/tmp/games.json DATABASE_URL=... node scripts/e2e-layout.mjs
//   E2E_SHOTS=<folder> saves a screenshot of every page that fails. E2E_ONLY=/start,/plus walks only those.
/* global document, getComputedStyle, location, NodeFilter, window */
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { HOW_TOS, howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';
import { paintedPhoto } from './painted-photo.mjs';
import { pictures } from './pictures.mjs';
import { auditIcons, auditUnfurl } from './unfurl-audit.mjs';
import { withGames } from './e2e-games-file.mjs';
import { postSignIn } from './e2e-sign-in.mjs';
import { WAYS_IN, isPage } from './ways-in.mjs';

const WEB = (process.env.E2E_URL ?? 'http://afterclass.localhost:3163').replace(/\/+$/, '');
const API_LOG = process.env.E2E_API_LOG;
const DATABASE_URL = process.env.DATABASE_URL;
const SHOTS = process.env.E2E_SHOTS;
const ONLY = process.env.E2E_ONLY?.split(',').map((s) => s.trim());
const TENANT = process.env.E2E_TENANT_ID ?? 'ten_rutgers';
/** The homepage's name (HOME_TITLE, apps/web/src/og/site-metadata.ts): no other page may go by it. */
const HOME_NAME = 'Afterclass · New game every week';
if (!API_LOG || !DATABASE_URL) {
  console.error('E2E_API_LOG and DATABASE_URL are required (see the top of this file).');
  process.exit(2);
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)) {
  console.error('Refusing to run: DATABASE_URL is not a local database.');
  process.exit(2);
}

export const SIZES = { phone: { width: 375, height: 667 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };

/**
 * What stands in for each `[part]` of a page's path. A value that names nothing real still walks the
 * page: its "not found" state is a screen a player can land on, and has to fit like any other.
 * `me` is replaced by the signed-in player's handle.
 */
const PARTS = {
  '/feed/round/[game]': ['bus', 'squirrels', 'sandwich', 'exam'],
  '/u/[handle]': ['me'],
  '/d/[code]': ['n0tadr0p0000'],
  '/partners/plan/[token]': ['not-a-plan'],
  '/room/[handle]': ['me', 'no_such_player'],
  '/admin/[section]': ['plus', 'board', 'growth', 'visits', 'reports'],
  '/admin/events/[slug]': ['no-such-event'],
  '/events/[slug]': ['no-such-event'],
  '/guilds/[slug]': ['no-such-guild'],
  '/schools/[slug]': ['no-such-school'],
  '/rps/[id]': ['no-such-bracket'],
  '/party/[code]': ['ZZZZ'],
  '/ambassadors/certificate/[term]': ['f26'],
  '/archives/[term]': ['f26'],
  '/archives/[term]/replay': ['f26'],
};

/** The windows the arcade is measured in: three phones up to the biggest, a tablet, and laptops from a short one to a tall one. */
export const ARCADE_SIZES = [
  [375, 667],
  [390, 844],
  [440, 956],
  [768, 1024],
  [1100, 700],
  [1280, 720],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];

/**
 * What the server answers for the player's note, where a pass is about one note: nothing to say, the most
 * a player can have lost, an offer, a next step in another game with the longest line a game has, and Quad
 * Pulse with three places, the most it lists. A scratch database has nothing painted over and nothing on
 * sale, so the suite answers for it. The note a new player gets is left to the server (`play`).
 */
const NOTES = {
  none: null,
  lost: { kind: 'territory', cells: 12480 },
  offer: { kind: 'plus_offer' },
  game: { kind: 'play_game', game: 'squirrels', name: 'Squirrels', line: 'Today: Hot hands. Every third tap in a row pays extra.', sub: 'Ranks start over on Jan 31.', key: 'Play Squirrels', href: '/squirrels' },
  pulse: {
    kind: 'territory',
    cells: 14,
    pulse: {
      regions: [
        { x: 104, y: 56, w: 16, h: 16, cells: 8, painters: 3, latestAt: Date.now() - 12 * 60_000 },
        { x: 32, y: 192, w: 16, h: 16, cells: 4, painters: 2, latestAt: Date.now() - 2 * 3600_000 },
        { x: 224, y: 8, w: 16, h: 16, cells: 2, painters: 1, latestAt: Date.now() - 26 * 3600_000 },
      ],
      more: 5,
    },
  },
};

// The same sentence a line longer. On a machine whose letters are wider the longest one is set that way
// (GitHub's runner, where the arcade once ended 12px below a 1100x700 window for it), so a laptop's one
// view is held with a line to spare and not by a hair.
const LONGER = { ...NOTES.game, line: `${NOTES.game.line.slice(0, -1)}, and the fourth pays double.` };

/**
 * Runs in the page: what the arcade promises and does not keep, as sentences. Empty when it keeps them
 * all. `note` names the note asked for, which the character on the stage must then say (`none`: they have
 * nothing to say and idle); `top` is the game that has to be on the stage; `figure` is who has to stand on
 * it, the player's own character (`you`) or a visitor's stand-in (`nobody`).
 */
function arcadeProblems({ note = null, top = 'QUAD', figure = 'nobody' } = {}) {
  const box = (el) => (el ? el.getBoundingClientRect() : null);
  const one = (q, root = document) => root.querySelector(q);
  const all = (q, root = document) => [...root.querySelectorAll(q)];
  const shown = (el) => el && window.getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
  const cross = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const problems = [];
  const wide = window.innerWidth >= 1100;
  const tabs = one('.ac-tabs');
  const floor = shown(tabs) ? box(tabs).top : window.innerHeight;

  // The week's game: its key in reach, and its art never under its card (Quad's mural is the whole stage).
  const hero = one('.ac-hero');
  if (!hero) problems.push('there is no game on top');
  else {
    const name = one('.ac-hero-name', hero).textContent.trim();
    if (name !== top) problems.push(`${name} is on top and it should be ${top}`);
    const art = box(one('.ac-hero-art', hero));
    const card = box(one('.ac-hero-card', hero));
    const key = box(one('.ac-play, .ac-hero-soon', hero));
    if (hero.dataset.art !== 'mural' && art.bottom > card.top + 1) problems.push(`the game's card covers its art by ${Math.round(art.bottom - card.top)}px`);
    if (hero.dataset.art !== 'mural' && art.height < 40) problems.push(`the game's art is only ${Math.round(art.height)}px tall`);
    if (!key) problems.push("the game's card has no key and no countdown");
    // Whatever the character says: it is said on the stage, and Quad Pulse's places stand under the game on a phone.
    else if (key.bottom > floor) problems.push(`the game's key ends ${Math.round(key.bottom - floor)}px below the first screen`);
    if (one('.ac-hero-name', hero).getClientRects().length > 0 && card.right > box(hero).right + 1) problems.push("the game's card is wider than its stage");
  }

  // The game slot's line: its room was kept (nothing moved when it arrived) and its parts stand apart.
  const room = one('.ar-slot');
  const line = one('.ac-slot', room ?? document);
  if (room && !line) problems.push("the game slot's line never arrived");
  if (room && line) {
    // One of our own lines always fits the room kept for it; a sponsor writes a line of their own length.
    const kept = parseFloat(window.getComputedStyle(room).minHeight) || 0;
    if (line.dataset.kind === 'house' && box(line).height > kept + 1) problems.push(`the slot line is ${Math.round(box(line).height)}px tall and ${kept}px was kept for it: the page jumped when it arrived`);
    const parts = ['.ac-slot-tag', '.ac-slot-text', '.ac-slot-go'].map((q) => box(one(q, line)));
    if (parts.some((p) => !p || p.width < 8)) problems.push('the slot line is missing its label, its words or its key');
    else if (cross(parts[0], parts[1]) || cross(parts[1], parts[2]) || cross(parts[0], parts[2])) problems.push("the slot line's label, words and key run into each other");
  }

  // Today's game: the crowd, the name and the key side by side.
  const band = one('.ac-daily');
  if (band) {
    const parts = ['.daily-band', '.ac-daily-name', '.ac-daily-play, .ac-daily-note'].map((q) => box(one(q, band)));
    if (parts.some((p) => !p || p.width < 8)) problems.push('the daily band is missing its crowd, its name or its key');
    else if (cross(parts[0], parts[1]) || cross(parts[1], parts[2]) || cross(parts[0], parts[2])) problems.push("the daily band's crowd, name and key run into each other");
  }

  // Somebody is on the stage, always: the player's own character, or a visitor's grey stand-in. They stand
  // on the game's card, inside the stage, and never on its scene or on the line in the corner of Quad's mural.
  const host = hero ? one('.os-host', hero) : null;
  const you = host ? box(one('.os-you', host)) : null;
  const war = hero ? box(one('.pixel-war-note', hero)) : null;
  const scene = hero && hero.dataset.art !== 'mural' ? box(one('.ac-hero-art', hero)) : null;
  if (hero) {
    const stage = box(hero);
    const card = box(one('.ac-hero-card', hero));
    if (!you || !one('.os-you .os-whole path', host)) problems.push('nobody stands on the stage');
    else {
      if (host.dataset.figure !== figure) problems.push(figure === 'you' ? "a stand-in is on the stage and not the player's own character" : "a player's character is on the stage for a visitor");
      if (you.left < stage.left - 1 || you.right > stage.right + 1 || you.top < stage.top - 1) problems.push('the character stands partly off the stage');
      if (Math.abs(you.bottom - card.top) > 6) problems.push(`the character's feet are ${Math.round(Math.abs(you.bottom - card.top))}px off the top of the game's card`);
      if (cross(you, war)) problems.push("the character stands on the line in the corner of Quad's mural");
      if (cross(you, scene)) problems.push("the character stands on the game's scene");
    }

    // What they say, whichever note the server chose: a bubble beside them, inside the stage and over the
    // card, its words and its key side by side on two lines at most. An offer says who it is for on a strip
    // from one edge of the stage to the other. Quad Pulse's line has no key: each place is one.
    const aside = one('.os-note', host ?? hero);
    const bubble = aside ? one('.os-say', aside) : null;
    const say = box(bubble);
    if (note && note !== 'none' && !say) problems.push('the character never said the note');
    if ((figure === 'nobody' || note === 'none') && say) problems.push(figure === 'nobody' ? "a visitor's stand-in says something" : 'the character says something with nothing to say');
    if (say && you) {
      const [text, go, fine] = ['.os-text', '.os-go', '.os-fine'].map((q) => box(one(q, aside)));
      if (!text || text.width < 8 || one('.os-text', aside).textContent.trim() === '') problems.push("the character's bubble has no words");
      if (cross(you, say)) problems.push('what the character says covers them');
      if (say.left < stage.left - 1 || say.right > stage.right + 1 || say.top < stage.top - 1) problems.push('what the character says reaches past the stage');
      if (say.bottom > card.top + 1) problems.push(`what the character says hangs ${Math.round(say.bottom - card.top)}px over the game's card`);
      const out = Math.max(0, ...all('*', bubble).map(box).filter((b) => b.width > 1 && b.height > 1).map((b) => Math.max(b.right - say.right, say.left - b.left)));
      if (out > 1) problems.push(`part of what the character says reaches ${Math.round(out)}px past its bubble`);
      // The words as they are set, line by line: a game's key stands in a corner of the words' own box.
      const lines = (el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const set = [];
        for (let words = walker.nextNode(); words; words = walker.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(words);
          set.push(...range.getClientRects());
        }
        return set.filter((r) => r.width > 1 && r.height > 1);
      };
      if (text && go && lines(one('.os-text', aside)).some((line) => cross(line, go))) problems.push("the bubble's words and its key run into each other");
      if (note === 'pulse' ? go : !go) problems.push(note === 'pulse' ? "the Quad Pulse line has a key of its own: its places are the keys" : 'the bubble has no key');
      // A note of ours is three words. A game's line is a sentence of its own, under the game's name.
      if (say.height > (note === 'game' ? 130 : 70)) problems.push(`the bubble is ${Math.round(say.height)}px tall: ${note === 'game' ? "a game's line should take four lines at most, under its name" : 'its line should take two lines at most'}`);
      if (cross(say, war)) problems.push("what the character says covers the line in the corner of Quad's mural");
      if (cross(say, scene)) problems.push("what the character says covers the game's scene");
      if (note === 'offer' && !fine) problems.push('the offer does not say who it is for');
      if (fine) {
        if (Math.abs(fine.left - stage.left) > 1 || Math.abs(fine.right - stage.right) > 1) problems.push("the line under an offer stops short of the stage's edges");
        if (Math.abs(fine.bottom - card.top) > 1) problems.push(`the line under an offer ends ${Math.round(Math.abs(fine.bottom - card.top))}px off the game's card`);
        if (cross(say, fine)) problems.push("the offer's bubble and the line under it run into each other");
        if (cross(fine, scene)) problems.push("the line under an offer covers the game's scene");
      }
    }
    // With somebody on the stage to say it, no band of the character's own stands over the games.
    if (one('.ac-whatnext-band')) problems.push('the "what next" band stands over the games though a character is on the stage');
  }

  // Quad Pulse's places stand off the stage, once: in a row across the page on a laptop, under the game
  // below that width. Every place is a link, and nothing in the row reaches past it.
  const lists = all('.ac-whatnext--pulse').filter(shown);
  const places = lists[0] ?? null;
  if (note === 'pulse') {
    if (lists.length !== 1) problems.push(`Quad Pulse's places are on the page ${lists.length} times: it should be once`);
    else {
      if (places.dataset.where !== (wide ? 'page' : 'lead')) problems.push(wide ? "Quad Pulse's places stand in the stage's column on a laptop" : "Quad Pulse's places stand over the game below a laptop's width");
      if (all('a', places).length < 3) problems.push(`Quad Pulse lists ${all('a', places).length} places to go to: it was sent three`);
      if (!wide && hero && box(places).top < box(hero).bottom - 1) problems.push("Quad Pulse's places start above the foot of the game");
    }
  } else if (lists.length > 0) problems.push("a list of Quad Pulse's places is on the page and none was sent");
  for (const next of all('.ac-whatnext:not(.ac-whatnext--slot)').filter(shown)) {
    const edge = box(next);
    const out = Math.max(0, ...all('*', next).map(box).filter((b) => b.width > 1 && b.height > 1).map((b) => Math.max(b.right - edge.right, edge.left - b.left)));
    if (out > 1) problems.push(`part of the "what next" card reaches ${Math.round(out)}px past its edge`);
  }

  // The shelf: full rows of covers that are all one size, and neither tiny nor huge.
  // Past eight the rest stand under the stage and the shelf, in rows of their own across the page.
  const beside = one('.ac-shelf:not(.ac-shelf--more)');
  const under = one('.ac-shelf--more');
  const covers = all('.ac-cover', beside).map(box);
  const more = under ? all('.ac-cover', under).map(box) : [];
  if (covers.length < 4 || covers.length > 8 || covers.length % 2 === 1) problems.push(`the shelf holds ${covers.length} covers: it should be an even number, four to eight`);
  const across = new Map();
  for (const c of more) across.set(Math.round(c.top), (across.get(Math.round(c.top)) ?? 0) + 1);
  if (new Set(across.values()).size > 1) problems.push(`the rows under the shelf hold ${[...across.values()].join(', ')} covers: one is short`);
  if (more.length > 0 && Math.max(...more.map((c) => c.width)) - Math.min(...more.map((c) => c.width)) > 1) problems.push('the covers under the shelf are not all one size');
  if (under && box(under).top < Math.max(box(beside).bottom, one('.ar-lead') ? box(one('.ar-lead')).bottom : 0)) problems.push('the rows under the shelf start beside the stage');
  const rows = new Map();
  for (const c of covers) rows.set(Math.round(c.top), (rows.get(Math.round(c.top)) ?? 0) + 1);
  if (new Set(rows.values()).size > 1) problems.push(`the shelf's rows hold ${[...rows.values()].join(', ')} covers: one is short`);
  if (window.innerWidth > 620 && rows.size !== 2 && hero) problems.push(`the shelf stands in ${rows.size} rows past a phone's width: it should be two`);
  if (Math.max(...covers.map((c) => c.width)) - Math.min(...covers.map((c) => c.width)) > 1) problems.push('the covers are not all one size');
  const widths = [...covers, ...more].map((c) => c.width);
  if (Math.min(...widths) < 110) problems.push(`a cover is only ${Math.round(Math.min(...widths))}px wide`);
  if (Math.max(...widths) > 240) problems.push(`a cover is ${Math.round(Math.max(...widths))}px wide: too big`);
  // A tall card beside the shelf must never pull its two rows apart.
  if (rows.size === 2 && covers.length > 0) {
    const [first, second] = [...rows.keys()].sort((a, b) => a - b);
    const ends = all('.ac-game', beside).filter((g) => Math.round(box(one('.ac-cover', g)).top) === first).map((g) => box(g).bottom);
    const apart = second - Math.max(...ends);
    if (apart > covers[0].height / 2) problems.push(`the shelf's two rows stand ${Math.round(apart)}px apart`);
  }

  // A phone: the words on top take one line, the stage is no taller than its scene, and on a phone of
  // today's height the whole of today's game is on the first screen too, whatever the character says.
  // (Only Quad Pulse's list of places, which stands under the game, comes first.)
  if (window.innerWidth <= 620) {
    const motto = one('.ac-motto');
    if (box(motto).height > parseFloat(window.getComputedStyle(motto).lineHeight) * 1.5) problems.push('the line on top takes two lines');
    const art = one('.ac-hero:not([data-art="mural"]) .ac-hero-art');
    if (art && box(art).height > box(art).width / 2 + 40) problems.push(`the stage is ${Math.round(box(art).height - box(art).width / 2)}px taller than its scene: empty bands`);
    if (band && window.innerHeight >= 800 && !places && box(band).bottom > floor) problems.push(`today's game ends ${Math.round(box(band).bottom - floor)}px below the first screen`);
  }

  // Quad's mural can be any height, so the column it stands in is never shorter than the shelf beside it.
  const mural = one('.ac-hero[data-art="mural"]');
  if (wide && mural) {
    const short = box(beside).bottom - box(one('.ar-lead')).bottom;
    if (Math.abs(short) > 2) problems.push(`the stage's column ends ${Math.round(short)}px above the shelf's`);
  }

  // A laptop: the stage, the line under it and both rows of covers, with their words, in one view.
  // (The Quad Pulse card takes a row of its own across the page, and the page is then taller by it.)
  if (wide && hero && !places) {
    const ends = [box(hero).bottom, room ? box(room).bottom : 0, ...all('.ac-game', beside).map((g) => box(g).bottom)];
    const end = Math.max(...ends);
    if (end > window.innerHeight) problems.push(`the page's games end ${Math.round(end - window.innerHeight)}px below one ${window.innerWidth}x${window.innerHeight} view`);
  }
  return problems;
}

/**
 * Runs in the character maker, on any part of it: every name in its two rows can be read, the keys on the
 * stage keep clear of each other and of the face, and there is room to see what is being picked.
 */
function auditMaker() {
  const one = (q) => document.querySelector(q);
  const all = (q) => [...document.querySelectorAll(q)];
  const cross = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const named = (el) => el.getAttribute('aria-label') ?? el.textContent.trim();
  const problems = [];
  // One row of groups and at most one of parts. A row once stayed behind when another group was opened.
  if (all('.ch-tabs').length !== 1 || all('.ch-parts').length > 1 || all('.ch-sheet').length !== 1) problems.push(`${all('.ch-tabs').length} rows of groups, ${all('.ch-parts').length} of parts and ${all('.ch-sheet').length} sheets`);

  for (const row of all('.ch-tabs, .ch-parts')) {
    const edge = row.getBoundingClientRect();
    for (const tab of row.querySelectorAll('[role=tab]')) {
      const box = tab.getBoundingClientRect();
      const open = tab.getAttribute('aria-selected') === 'true';
      if (box.left < edge.left - 1 || box.right > edge.right + 1) {
        if (open) problems.push(`"${named(tab)}" is open and out of view in its row`);
        continue; // the rest of a row that is swiped
      }
      const words = document.createRange();
      words.selectNodeContents(tab);
      const at = words.getBoundingClientRect();
      const over = new Set();
      for (const x of [0.1, 0.5, 0.9]) {
        for (const y of [0.1, 0.5, 0.9]) {
          const top = document.elementFromPoint(at.left + at.width * x, at.top + at.height * y);
          if (!top || !tab.contains(top)) over.add(top ? `<${top.tagName.toLowerCase()}.${top.className}>` : 'the edge of the screen');
        }
      }
      if (over.size > 0) problems.push(`covered: "${named(tab)}" is under ${[...over].join(' and ')}`);
    }
  }

  const keys = all('.ch-lead button, .ch-lead a, .ch-top button, .ch-tools button, .ch-move button').map((el) => ({ name: named(el), box: el.getBoundingClientRect() }));
  const stage = one('.ch-stage').getBoundingClientRect();
  // The head is 28 of the picture's 40 cells across, in the middle, down to row 31; there the jaw rounds in.
  const stand = one('.ch-stand').getBoundingClientRect();
  const [left, right] = [stand.left + (stand.width * 6) / 40, stand.left + (stand.width * 34) / 40];
  keys.forEach(({ name, box }, i) => {
    if (box.top < 0 || box.bottom > stage.bottom + 1 || box.left < 0 || box.right > stage.right + 1) problems.push(`the ${name} key is off the stage`);
    for (const other of keys.slice(i + 1)) if (cross(box, other.box)) problems.push(`the ${name} key is over the ${other.name} key`);
  });
  for (const el of all('.ch-move, .ch-tools button, .ch-lead > *')) {
    const box = el.getBoundingClientRect();
    if (box.left < right && box.right > left && box.top < stand.top + (stand.height * 31) / 54 && box.bottom > stand.top) problems.push(`the ${named(el)} key is over the face`);
  }

  const sheet = one('.ch-sheet').getBoundingClientRect();
  const under = Math.max(sheet.top, ...all('.ch-ink').map((el) => el.getBoundingClientRect().bottom));
  const option = one('.ch-option');
  if (option && Math.min(sheet.bottom, window.innerHeight) - under < option.getBoundingClientRect().height) problems.push('not one option can be seen whole');
  return problems;
}

/** Runs in the maker and on its photo screens: the way out is bottom left on a phone, however it is held, and top left on a wide screen. */
function auditWayOut() {
  const screens = [...document.querySelectorAll('.ch-maker, .ch-selfie')];
  const key = screens.at(-1).querySelector(':scope > .ch-lead > *');
  if (!key) return ['there is no way out'];
  const box = key.getBoundingClientRect();
  const sheet = screens.length === 1 ? document.querySelector('.ch-panel').getBoundingClientRect() : null;
  // A sheet across the whole screen is its bottom edge: the key stands on it.
  const floor = sheet && sheet.left < 1 ? sheet.top : window.innerHeight;
  const phone = window.innerWidth < 860 || window.innerHeight <= 480;
  const at = `${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.left)},${Math.round(box.top)}`;
  if (box.width < 44 || box.height < 44) return [`the way out is ${at}, smaller than a thumb`];
  if (box.left > 24 || (phone ? floor - box.bottom > 24 || box.bottom > floor : box.top > 24)) return [`the way out is ${at}, not in the ${phone ? 'bottom' : 'top'} left corner`];
  return [];
}

/** Runs in the maker with an iPhone's island and home bar over it, which it is drawn under in the app: nothing is behind either. */
function auditIsland({ top, bottom }) {
  const problems = [];
  for (const el of document.querySelectorAll('.ch-lead > *, .ch-save, .ch-tools button, .ch-move')) {
    const box = el.getBoundingClientRect();
    if (box.top < top || box.bottom > window.innerHeight - bottom) problems.push(`the ${el.getAttribute('aria-label') ?? el.textContent} key is behind the phone's own bars`);
  }
  // Hair and headwear start on the picture's second row.
  const stand = document.querySelector('.ch-stand').getBoundingClientRect();
  const hair = stand.top + (stand.height * 2) / 54;
  if (hair < top) problems.push(`the top of the head is at ${Math.round(hair)}, behind the island`);
  return problems;
}

/** Every page path under apps/web/src/app: route groups `(x)` drop out, `[part]` stays for PARTS. */
function pages() {
  const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'src', 'app');
  const found = [];
  const walk = (dir, route) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === 'page.tsx') found.push(route || '/');
    }
  };
  walk(app, '');
  return found.sort();
}

let failed = 0;
let walked = 0;
/** Pages that showed shapes while they loaded. */
const loaded = new Set();
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  if (!ok || process.env.E2E_VERBOSE) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `\n       ${detail}` : ''}`);
}
let phones = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';

async function fromLog(from, pattern) {
  for (let i = 0; i < 80; i += 1) {
    const hit = [...readFileSync(API_LOG, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
    if (hit) return hit;
    await sleep(100);
  }
  throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
}

/** A signed-in browser. With `named`, first run is already behind them. */
async function signIn(browser, handle, named) {
  const context = await browser.newContext({ viewport: SIZES.phone });
  await howTosSeen(context);
  const from = readFileSync(API_LOG, 'utf8').length;
  await postSignIn(context, `${WEB}/api/v1/auth/verify/request`, { email: `${handle}@rutgers.edu` }, { what: 'sign-in request', expected: 202 });
  const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
  await postSignIn(context, `${WEB}/api/v1/auth/verify/confirm`, { token }, { what: 'sign-in confirm', expected: 200 });
  if (named) {
    const set = await context.request.patch(`${WEB}/api/v1/account`, { data: { handle } });
    if (set.status() !== 200) throw new Error(`username: ${set.status()} ${await set.text()}`);
    // Where the stack can text a code (TEXTS_DEV_LOG=1), first run cannot end without a verified number.
    const prefs = await (await context.request.get(`${WEB}/api/v1/notifications/preferences`)).json();
    if (prefs.available === true && !prefs.phone?.verified) {
      phones += 1;
      const sent = readFileSync(API_LOG, 'utf8').length;
      const number = `(201) 555-${String((Date.now() + phones) % 10000).padStart(4, '0')}`;
      const texted = await context.request.post(`${WEB}/api/v1/account/phone`, { data: { phone: number } });
      if (texted.status() >= 300) throw new Error(`phone: ${texted.status()} ${await texted.text()}`);
      const code = await fromLog(sent, /\[texts\][^\n]*?\b(\d{6})\b/g);
      const verified = await context.request.post(`${WEB}/api/v1/account/phone/verify`, { data: { code } });
      if (verified.status() >= 300) throw new Error(`phone code: ${verified.status()} ${await verified.text()}`);
    }
    // First run asks for the class year and the age answer before it ends.
    const offer = await (await context.request.get(`${WEB}/api/v1/account/onboarding`)).json();
    const about = await context.request.patch(`${WEB}/api/v1/account`, { data: { graduationYear: offer.years[0], ageLine: true } });
    if (about.status() !== 200) throw new Error(`class year: ${about.status()} ${await about.text()}`);
    const done = await context.request.post(`${WEB}/api/v1/account/onboarding/complete`, { data: {} });
    if (done.status() !== 200) throw new Error(`first run: ${done.status()} ${await done.text()}`);
  }
  return context;
}

/** The page as it stands, at every size. `also` runs in the page and answers more problems of the same kind. */
async function fits(page, name, also = [], sizes = SIZES) {
  const was = page.viewportSize();
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await sleep(250);
    const problems = [...(await auditLayout(page)), ...(await Promise.all(also.map((audit) => page.evaluate(audit)))).flat()];
    walked += 1;
    check(`${name} @${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 6).join('\n       '));
    if (SHOTS && problems.length > 0) await page.screenshot({ path: `${SHOTS}/${slug(name)}-${size}.png`, fullPage: true });
  }
  if (was) await page.setViewportSize(was);
}

/**
 * No screen is a dead end (docs/FRONTEND.md "The way back"). On a phone every page either is a place
 * the player is standing on (its tab, or You, is lit) or carries one round key in its bottom
 * left corner that is a real link to another page. The room covers the tabs, so its key is the first one of its own
 * bar, in the bottom left corner. A one-job page has no tabs and keeps the name as its way out; sign-in and
 * first run have a frame of their own. With `press`, the key is pressed too and has to leave the page.
 */
async function wayBack(page, name, press) {
  const found = await page.evaluate(() => {
    const seen = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || r.width === 0 || r.height === 0) return null;
      const tray = document.querySelector('.quad-game-dock')?.getBoundingClientRect();
      const floor = tray && tray.left < r.right ? tray.top : window.innerHeight;
      return { left: r.left, top: r.top, width: r.width, height: r.height, foot: floor - r.bottom, game: el.matches('.quad-back'), href: el.getAttribute('href') ?? '' };
    };
    const first = (selector) => [...document.querySelectorAll(selector)].map(seen).find(Boolean) ?? null;
    return {
      key: first('a.ac-back, a.quad-back, a.rm-leave'),
      low: Boolean(first('a.rm-leave, a.ac-back')),
      lit: first('.ac-tabs a[aria-current="page"], .ac-bar a.ac-me[aria-current="page"]'),
      tabs: first('.ac-tabs'),
      name: first('.ac-bar a.ac-bar-mark'),
      first: first('.st'),
      back: first('.st-back'),
      path: location.pathname,
    };
  });
  if (found.lit) return;
  if (found.first) {
    // First run and sign-in are one screen at a time with no bar: the way back is the round key at the
    // thumb, and a first screen has nothing behind it.
    check(`${name}: first run has no bar and no tabs over it`, !found.tabs && !found.name);
    if (found.path === '/signin') check(`${name}: the back key is thumb-sized, in the bottom left corner`, Boolean(found.back) && !found.back.href && found.back.width >= 44 && found.back.height >= 44 && found.back.left < 96 && found.back.top > found.first.height / 2, JSON.stringify(found.back));
    return;
  }
  if (!found.key) {
    check(`${name} has a way back`, !found.tabs && Boolean(found.name), 'no back key, no lit tab, and no name to go home by');
    return;
  }
  const { key, low } = found;
  const to = key.href ? new URL(key.href, page.url()).pathname : '';
  // Bottom left, under the thumb: beside the tabs, first in the room's bar, and on Quad at the foot of the page or of the board above the tray.
  const under = key.game ? page.viewportSize().width < 860 : low;
  const corner = key.left < 96 && (under ? key.foot >= 0 && key.foot <= (key.game ? 24 : 60) : key.top < 140);
  check(`${name}: the back key is thumb-sized, in the ${under ? 'bottom' : 'top'} left corner`, key.width >= 44 && key.height >= 44 && corner, `${Math.round(key.width)}x${Math.round(key.height)} at ${Math.round(key.left)},${Math.round(key.top)}`);
  check(`${name}: the back key is a link to another page`, to !== '' && to !== found.path, `href ${key.href || '(none)'}`);
  if (!press) return;
  // A new player's practice round opens over the game; it is put away first, as a player would.
  const skip = page.locator('dialog[open] .quad-tutorial__skip');
  if (await skip.count()) await skip.click();
  const from = new URL(page.url());
  const pressed = await page.locator('a.ac-back:visible, a.quad-back:visible, a.rm-leave:visible').first().click({ timeout: 5000 }).then(() => true, () => false);
  const left = pressed && (await page.waitForURL((url) => url.pathname !== from.pathname || url.origin !== from.origin, { timeout: 8000 }).then(() => true, () => false));
  check(`${name}: pressing the back key leaves the page`, left, pressed ? `still at ${page.url()}` : 'the key could not be pressed: something covers it');
}

/** What a player sees while a page waits for its answers, read in the page. */
function waiting() {
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top < window.innerHeight && getComputedStyle(el).visibility !== 'hidden' ? r : null;
  };
  const tabs = document.querySelector('.ac-tabs');
  const floor = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect().top : window.innerHeight;
  const words = [];
  for (const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walk.nextNode(); ) {
    const el = walk.currentNode.parentElement;
    const r = el && !el.closest('script, style, title') ? seen(el) : null;
    if (r && r.width > 2 && /^\s*(loading|one moment|please wait)/i.test(walk.currentNode.data)) words.push(walk.currentNode.data.trim());
  }
  const bones = [...document.querySelectorAll('.bn')].filter(seen);
  const drawn = [...document.querySelectorAll('.bn > *, .bn > * > *')].map(seen).filter(Boolean);
  const foot = document.querySelector('.ac-foot');
  const steady = {};
  for (const [name, selector] of Object.entries({ 'the tickets': '.ac-bar-tix', 'the streak': '.sk-top', 'the bell': '.ac-bell', 'your face': '.ac-bar .ac-me', 'the title': '.ac-marquee h1' })) {
    const el = document.querySelector(selector);
    const r = el?.getBoundingClientRect();
    // A title that turns into another one ("School not found") is a new title, not the same one moved.
    if (r && r.width > 0) steady[`${name}${name === 'the title' ? ` "${el.textContent}"` : ''}`] = [Math.round(r.left), Math.round(r.top)];
  }
  return {
    words,
    bones: bones.length,
    page: bones.some((el) => !el.classList.contains('bn-part')),
    end: Math.round((Math.max(0, ...drawn.map((r) => Math.min(r.bottom, floor))) / floor) * 100),
    foot: foot ? Math.round(floor - foot.getBoundingClientRect().top) : 0,
    steady,
  };
}

/**
 * A page while it loads (docs/FRONTEND.md §9c-4). Every read is held back, as a slow connection would:
 * the screen must show the shape of what is coming, never a word like "Loading", and when the answers
 * land, what was already there must not have moved.
 */
async function loads(context, url) {
  for (const size of ['phone', 'desktop']) {
    const page = await context.newPage();
    await page.setViewportSize(SIZES[size]);
    let answer = () => {};
    const held = new Promise((resolve) => {
      answer = resolve;
    });
    await page.route('**/api/v1/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (route.request().method() === 'GET' && pathname !== '/api/v1/account') await held;
      await route.continue().catch(() => {}); // the page may be closed by now
    });
    const name = `${url} while it loads @${size}`;
    await page.goto(`${WEB}${url}`);
    // The account answers first, as it does for a player; from there on the page is on its own.
    await page.locator('.ac-bar .ac-me, .quad-bar, .rm-wait, main').first().waitFor({ timeout: 8000 }).catch(() => {});
    await sleep(700);
    const before = await page.evaluate(waiting);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/loading-${slug(url)}-${size}.png` });
    check(`${name}: shapes, not words`, before.words.length === 0, before.words.join(', '));
    if (before.page) {
      check(`${name}: the shapes fill the first screen`, before.end >= (size === 'phone' ? 75 : 60), `they end ${before.end}% down it`);
      check(`${name}: the page's foot waits below`, before.foot <= 0, `it stands ${before.foot}px up the first screen`);
    }
    answer();
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await page.locator('.bn').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    await sleep(150);
    const after = await page.evaluate(waiting);
    check(`${name}: the shapes give way to the page`, after.bones === 0, `${after.bones} still there`);
    const moved = Object.entries(before.steady).flatMap(([what, [x, y]]) => {
      const now = after.steady[what];
      return now && Math.hypot(now[0] - x, now[1] - y) > 2 ? [`${what} moved ${now[0] - x}, ${now[1] - y}px`] : [];
    });
    check(`${name}: nothing moves when the answers land`, moved.length === 0, moved.join('\n       '));
    loaded.add(before.bones > 0 ? url : '');
    await page.close();
  }
}

/**
 * Every way in is there to press (docs/FRONTEND.md §9c "The way in", scripts/ways-in.mjs). Each page a way
 * stands on is opened as whoever is shown it, what the list says is pressed first is pressed, and the link
 * has to be on the page. A way that stands only at times (a game that is on, a list with a row in it) is
 * looked for and counted, and is not held against a stack where its time has not come.
 */
async function waysIn(guest, player) {
  const asked = WAYS_IN.filter((row) => row.site.from !== undefined && !(row.site.from.includes('[')));
  const stands = new Map();
  for (const row of asked) {
    const { from, press = '', who = 'player' } = row.site;
    const key = JSON.stringify([who === 'visitor' ? 'visitor' : 'player', from === '*' ? '/you' : from, press]);
    stands.set(key, [...(stands.get(key) ?? []), row]);
  }
  let found = 0;
  const away = [];
  // Quad lives on a host of its own and the arcade links that host alone: where its front door leads is the page meant.
  const game = new URL((await guest.request.get(`${WEB}/canvas`)).url()).origin;
  const front = game === new URL(WEB).origin ? '/' : new URL((await guest.request.get(game)).url()).pathname;
  const lands = (href) => {
    const url = new URL(href);
    return url.origin === game && game !== new URL(WEB).origin && url.pathname === '/' ? front : url.pathname;
  };
  for (const [key, rows] of stands) {
    const [who, from, press] = JSON.parse(key);
    const page = await (who === 'visitor' ? guest : player).newPage();
    await open(page, `${WEB}${from}`);
    let pressed = true;
    if (press) {
      pressed = await page.locator(press).first().click({ timeout: 5000 }).then(() => true, () => false);
      await sleep(250);
    }
    const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].flatMap((a) => {
      try {
        return [new URL(a.href, location.href).href];
      } catch {
        return [];
      }
    }));
    const links = hrefs.filter((href) => /^https?:/.test(href)).map(lands);
    for (const row of rows) {
      const there = pressed && links.some((pathname) => isPage(row.page, pathname));
      const name = `${row.page} opens from ${from === '/you' && row.site.from === '*' ? 'every screen' : from}: ${row.site.by}`;
      if (there) found += 1;
      if (row.site.when) {
        if (!there) away.push(`${row.page} (${row.site.when})`);
      } else {
        check(name, there, pressed ? `no link to it among the ${links.length} on ${page.url()}` : `"${press}" could not be pressed on ${page.url()}`);
      }
    }
    if (SHOTS && rows.some((row) => !row.site.when && !links.some((pathname) => isPage(row.page, pathname)))) await page.screenshot({ path: `${SHOTS}/ways-in-${slug(from)}.png`, fullPage: true });
    await page.close();
  }
  console.log(`layout e2e: ${found} ways in found on the pages they stand on${away.length > 0 ? `; not standing in this stack: ${away.join(', ')}` : ''}`);
  check('the ways in that always stand were pressed for', found >= 40, `${found} found`);
}

async function open(page, url) {
  await page.goto(url);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // a game keeps a socket open
  await page.locator('.ac-loading').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  // Entrances finish before anything is measured: a card half-way through sliding in overlaps its neighbour.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
}

const routes = pages();
const missing = routes.filter((r) => r.includes('[') && !PARTS[r]);
if (missing.length > 0) {
  console.error(`These pages have a [part] in their path and no entry in PARTS (scripts/e2e-layout.mjs), so they would go unwalked:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const db = new pg.Client({ connectionString: DATABASE_URL, options: '-c TimeZone=UTC' });
const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
try {
  const me = `fit${run}`.slice(0, 20);
  const player = await signIn(browser, me, true);
  await db.query(`UPDATE "Membership" m SET role = 'admin' FROM "User" u WHERE u.id = m."userId" AND u.email = $1 AND m."tenantId" = $2`, [`${me}@rutgers.edu`, TENANT]);
  const guest = await browser.newContext({ viewport: SIZES.phone });
  // A visitor meets every how-to's cards, but a practice round is a round in play, with no way back on the screen:
  // its page is walked as its lobby, and each round's own browser walk holds it to every size.
  await howTosSeen(guest, { except: HOW_TOS.filter((how) => !how.played).map((how) => how.id) });
  const urls = routes.flatMap((r) => (r.includes('[') ? PARTS[r].map((v) => r.replace(/\[[^\]]+\]/, v === 'me' ? me : v)) : [r])).filter((u) => !ONLY || ONLY.includes(u));

  // ---- Every page as a link in a chat: a reader with no sign-in and no JavaScript gets a rich bubble ----
  const cards = new Map();
  let unfurled = 0;
  for (const url of urls) {
    const problems = await auditUnfurl(`${WEB}${url}`, cards);
    unfurled += 1;
    check(`${url} unfurls in Messages`, problems.length === 0, problems.join('\n       '));
  }
  if (!ONLY) {
    for (const origin of [WEB, new URL((await guest.request.get(`${WEB}/canvas`)).url()).origin]) {
      const problems = await auditIcons(origin);
      check(`${origin} serves the icons a phone asks for on its own`, problems.length === 0, problems.join('\n       '));
    }
  }
  console.log(`layout e2e: ${unfurled} links read as Messages reads them, ${cards.size} pictures fetched`);

  for (const [who, context] of [['signed out', guest], ['signed in', player]]) {
    const page = await context.newPage();
    const brokenPictures = pictures(page);
    for (const url of urls) {
      if (url === '/start') continue; // walked step by step below
      await open(page, `${WEB}${url}`);
      await fits(page, `${url} (${who})`);
      // The name in the tab, in the browser's list of ways back and read out on arrival: this page's own.
      const name = await page.title();
      check(`${url} (${who}) goes by its own name`, name !== '' && (name === HOME_NAME) === (new URL(page.url()).pathname === '/'), `"${name}" at ${page.url()}`);
      const broken = await brokenPictures();
      check(`${url} (${who}): every picture loads`, broken.length === 0, broken.slice(0, 6).join('\n       '));
      // Last, because it leaves the page. Pressed once per page, signed in: that is where every room opens.
      await wayBack(page, `${url} (${who})`, who === 'signed in');
    }
    await page.close();
  }
  // ---- Every page has a way in, there to press ----------------------------------------------------------
  if (!ONLY) await waysIn(guest, player);

  // ---- Every page while its answers are on the way ----------------------------------------------------
  for (const url of urls) if (url !== '/start') await loads(player, url);
  loaded.delete('');
  console.log(`layout e2e: ${loaded.size} pages draw their shapes while they load`);
  if (!ONLY) check('the pages that wait for an answer draw its shape', loaded.size >= 30, [...loaded].join(' '));

  // A page nobody made: the not-found screen.
  if (!ONLY) {
    const page = await guest.newPage();
    const brokenPictures = pictures(page);
    // On Afterclass an unknown top-level address goes home (routes.ts); one under a real room is a 404.
    const lost = await page.goto(`${WEB}/u/no-such/page-${run}`);
    check('a missing Afterclass page answers 404 with the drawn page', lost?.status() === 404 && (await page.locator('.lost-room svg').count()) === 1, `status ${lost?.status()} at ${page.url()}`);
    await fits(page, 'a missing Afterclass page');
    const lostPictures = await brokenPictures();
    check('a missing Afterclass page: every picture loads', lostPictures.length === 0, lostPictures.slice(0, 6).join('\n       '));
    // The same on the game host, which /canvas leads to.
    await page.goto(`${WEB}/canvas`);
    const game = new URL(page.url()).origin;
    const gone = await page.goto(`${game}/no-such-page-${run}`);
    check('a missing Quad page answers 404 with the drawn page', gone?.status() === 404 && (await page.locator('.lost-quad svg').count()) === 1, `status ${gone?.status()} at ${page.url()}`);
    await fits(page, 'a missing Quad page');
    const gonePictures = await brokenPictures();
    check('a missing Quad page: every picture loads', gonePictures.length === 0, gonePictures.slice(0, 6).join('\n       '));
    for (const [name, origin] of [['Afterclass', WEB], ['Quad', game]]) {
      const robots = await page.request.get(`${origin}/robots.txt`);
      const map = await page.request.get(`${origin}/sitemap.xml`);
      const text = await robots.text();
      check(`${name} serves robots.txt and a sitemap`, robots.status() === 200 && text.includes(`Sitemap: ${origin}/sitemap.xml`) && text.includes('Disallow: /api/') && map.status() === 200 && (await map.text()).includes(`<loc>${origin}/`), `robots ${robots.status()}, sitemap ${map.status()}`);
    }
    await page.close();
  }

  // ---- The arcade's own promises, as a visitor's front door and as a player's tab ----------------------
  if (!ONLY || ONLY.includes('/') || ONLY.includes('/arcade')) {
    const keepsPromises = async (who, context, url, { note = null, top = 'QUAD', card = note && note in NOTES ? NOTES[note] : undefined, sizes = ARCADE_SIZES } = {}) => {
      const page = await context.newPage();
      const figure = context === guest ? 'nobody' : 'you';
      if (card !== undefined) await page.route('**/api/v1/next', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ decisionId: 'e2e-layout', card }) }));
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await open(page, `${WEB}${url}`);
        // The slot's line comes from the API after the page does; so do (signed in) the player's own
        // character and what they say.
        await page.locator('.ar-slot .ac-slot').waitFor({ timeout: 5000 }).catch(() => {});
        await page.locator(`.os-host[data-figure="${figure}"] .os-whole`).first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
        if (note && note !== 'none') await page.locator('.os-say').waitFor({ timeout: 5000 }).catch(() => {});
        if (note === 'pulse') await page.locator('.ac-whatnext--pulse >> visible=true').first().waitFor({ timeout: 5000 }).catch(() => {});
        // The bubble opens its own room and the character comes up from behind the card: measured once that is done.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        await sleep(300);
        // With a note, the page is also read the way every page is: nothing spilled, cut off or overlapping.
        const problems = [...(note ? await auditLayout(page) : []), ...(await page.evaluate(arcadeProblems, { note, top, figure }))];
        walked += 1;
        check(`the arcade keeps its promises: ${url} (${who}) @${width}x${height}`, problems.length === 0, problems.join('\n       '));
        if (SHOTS && problems.length > 0) await page.screenshot({ path: `${SHOTS}/arcade-${slug(who)}-${width}x${height}.png`, fullPage: true });
      }
      await page.close();
    };
    await keepsPromises('signed out', guest, '/');
    await keepsPromises('signed in, with nothing to be told', player, '/arcade', { note: 'none' });
    await keepsPromises('signed in, with no pixel today', player, '/arcade', { note: 'play' });
    await keepsPromises('signed in, with pixels painted over', player, '/arcade', { note: 'lost' });
    await keepsPromises('signed in, with an offer', player, '/arcade', { note: 'offer' });
    await keepsPromises("signed in, with a next step in another game", player, '/arcade', { note: 'game' });
    await keepsPromises('signed in, with the Quad Pulse places', player, '/arcade', { note: 'pulse' });
    // A laptop's one view, with the longest sentence set a line longer than this machine sets it.
    const LAPTOPS = ARCADE_SIZES.filter(([width]) => width >= 1100);
    await keepsPromises('signed in, with a next step in another game said a line longer', player, '/arcade', { note: 'game', card: LONGER, sizes: LAPTOPS });
    // Any other game stands a drawn scene above its card instead of Quad's mural behind it.
    const seen = await withGames({ quad: { enabled: false }, bracket: { enabled: true } }, async () => {
      await keepsPromises('signed out, another game on top', guest, '/', { top: 'THE BRACKET' });
      await keepsPromises('signed in, another game on top and nothing to be told', player, '/arcade', { note: 'none', top: 'THE BRACKET' });
      await keepsPromises('signed in, another game on top and an offer', player, '/arcade', { note: 'offer', top: 'THE BRACKET' });
      await keepsPromises('signed in, another game on top and a next step in a third', player, '/arcade', { note: 'game', top: 'THE BRACKET' });
      await keepsPromises('signed in, another game on top and a next step in a third said a line longer', player, '/arcade', { note: 'game', card: LONGER, top: 'THE BRACKET', sizes: LAPTOPS });
    });
    check('the arcade was walked with another game on top', seen || !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the file the API and the web app read, a copy of scripts/e2e-games.json');

    // A returning player's account is read after the page is drawn. Their place on the stage is kept, empty,
    // until it is: they are never shown a stranger first, and nothing moves when they take it. (The game's
    // card grows by its live line when that arrives, so the stage is measured once it has.)
    for (const [width, height] of [ARCADE_SIZES[1], ARCADE_SIZES[4]]) {
      const page = await player.newPage();
      await page.setViewportSize({ width, height });
      let answer = () => {};
      const held = new Promise((resolve) => { answer = resolve; });
      await page.route('**/api/v1/account', async (route) => { await held; await route.continue().catch(() => {}); });
      await page.route('**/api/v1/next', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ decisionId: 'e2e-layout', card: null }) }));
      const live = page.waitForResponse((res) => res.url().includes('/api/v1/games/live'), { timeout: 10000 }).catch(() => null);
      await page.goto(`${WEB}/arcade`);
      await page.locator('.ac-hero .os-you').waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
      await live;
      await page.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => setTimeout(done, 150)))));
      const boxes = () => page.evaluate(() => ['.ac-hero', '.ac-hero-card', '.os-you'].map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : 'missing'; }).join(' | '));
      const waiting = await page.evaluate(() => ({ figure: document.querySelector('.os-host')?.dataset.figure ?? null, drawn: document.querySelectorAll('.os-you .os-whole').length }));
      const before = await boxes();
      check(`a returning player's place on the stage is kept, with nobody in it yet @${width}x${height}`, waiting.figure === 'wait' && waiting.drawn === 0, `figure ${waiting.figure}, ${waiting.drawn} drawn`);
      answer();
      const came = await page.locator('.os-host[data-figure="you"] .os-whole path').first().waitFor({ state: 'attached', timeout: 10000 }).then(() => true, () => false);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
      const after = await boxes();
      check(`their own character takes it, and nothing on the stage moves @${width}x${height}`, came && before === after && !before.includes('missing'), `before ${before}\n       after  ${after}`);
      walked += 1;
      await page.close();
    }
  }

  // ---- The how-to behind the streak card's "?" key: every card of it fits --------------------------------
  if (!ONLY || ONLY.includes('/you')) {
    const page = await player.newPage();
    await open(page, `${WEB}/you`);
    await page.getByRole('button', { name: 'How streaks work' }).click();
    const sheet = page.locator('dialog.ht[open]');
    await sheet.waitFor();
    const words = await sheet.locator('.fd-card .fd-word').allTextContents();
    for (let i = 0; i < words.length; i += 1) {
      await sheet.locator('.ht-row').evaluate((el, n) => el.scrollTo({ left: n * el.clientWidth }), i);
      // The card's scene plays as it arrives: measured once it has.
      await sleep(250);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
      await fits(page, `/you: how streaks work, ${words[i]}`);
    }
    check('every card of how streaks work was walked', words.length === 5, words.join(' > '));
    await page.close();
  }

  // ---- First run, screen by screen: a visitor up to the code, then a new account to the end ------------
  if (!ONLY || ONLY.includes('/start')) {
    /** Every screen of first run is one screen: at every size, nothing on it is up or down. */
    const screen = async (on, name) => {
      await on.locator('.st-slide--gone').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
      await on.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
      await fits(on, `/start: ${name}`);
      const was = on.viewportSize();
      for (const viewport of Object.values(SIZES)) {
        await on.setViewportSize(viewport);
        await sleep(200);
        const over = await on.locator('.st-panel').evaluate((el) => el.scrollHeight - el.clientHeight);
        check(`/start: ${name}: nothing to scroll to @${viewport.width}x${viewport.height}`, over <= 0, `${over}px`);
        const slid = await on.locator('.st').evaluate((el) => [el.scrollLeft, el.scrollTop].join());
        check(`/start: ${name}: its frame stands where it belongs @${viewport.width}x${viewport.height}`, slid === '0,0', slid);
      }
      if (was) await on.setViewportSize(was);
    };
    const visitor = await guest.newPage();
    await open(visitor, `${WEB}/start`);
    await visitor.getByRole('button', { name: 'Hop on' }).waitFor();
    // Every place the opening goes through, each with its line.
    for (const place of ['stop', 'bus', 'room']) {
      const words = visitor.locator(`.fs-place[data-place="${place}"]:not(.fs-place--gone) .fs-line`);
      await words.waitFor({ timeout: 45000 });
      await screen(visitor, `the opening, ${(await words.textContent()) ?? ''}`);
    }
    await visitor.getByRole('button', { name: 'Hop on' }).click();
    await visitor.getByRole('heading', { name: 'Your seat is open.' }).waitFor();
    await screen(visitor, 'the email');
    await visitor.getByLabel('University email').fill('not an address');
    await visitor.getByRole('button', { name: 'Email me a code' }).click();
    await visitor.locator('.st-step .ac-notice').waitFor();
    await screen(visitor, 'the email (not one)');
    // The longest address there is to show, whole.
    await visitor.getByLabel('University email').fill(`${'w'.repeat(48)}${run}@rutgers.edu`);
    await visitor.getByRole('button', { name: 'Email me a code' }).click();
    await visitor.getByRole('heading', { name: 'Check your email.' }).waitFor();
    await screen(visitor, 'the code');
    await visitor.getByLabel('Six-digit code from the email').fill('000000');
    await visitor.locator('.st-step .ac-notice').waitFor();
    await screen(visitor, 'the code (wrong)');
    await visitor.close();

    const fresh = await signIn(browser, `new${run}`.slice(0, 20), false);
    const page = await fresh.newPage();
    const brokenPictures = pictures(page);
    await open(page, `${WEB}/start`);
    await page.getByRole('heading', { name: 'Pick your name' }).waitFor();
    await screen(page, 'Pick your name (empty)');
    // The longest name allowed, and one that is taken: the two widest states of the sticker and the hint.
    await page.locator('#st-handle').fill('W'.repeat(24));
    await sleep(700);
    await screen(page, 'Pick your name (24 characters)');
    await page.locator('#st-handle').fill(me);
    await page.locator('#st-name-hint').filter({ hasText: 'Taken' }).waitFor({ timeout: 8000 });
    await screen(page, 'Pick your name (taken)');
    await page.locator('#st-handle').fill(`new${run}`.slice(0, 20));
    await page.locator('#st-name-hint').filter({ hasText: "It's yours." }).waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'Continue' }).click();
    const seen = ['Pick your name'];
    for (let i = 0; i < 7; i += 1) {
      const heading = await page
        .locator('.st-slide:not([inert]) .st-title, .ch-title h1') // the character maker fills the screen, so its heading is its own
        .filter({ hasNotText: new RegExp(`^(${seen.join('|')})$`) })
        .first()
        .textContent({ timeout: 8000 })
        .catch(() => null);
      if (!heading) break;
      const here = heading.trim();
      seen.push(here.startsWith("You're in") ? 'the last screen' : here);
      if (seen.at(-1) !== 'Make it you') await screen(page, seen.at(-1));
      // The phone step cannot be skipped and needs a texted code; the platform suite walks past it.
      if (here === 'Verify your phone' || seen.at(-1) === 'the last screen') break;
      if (here === 'Pick your class') {
        await page.locator('.st-step').getByRole('button', { name: 'Continue' }).click();
        await page.locator('.st-step .ac-notice').waitFor();
        await screen(page, 'Pick your class (nothing picked)');
        await page.locator('.st-later').click();
        await screen(page, 'Pick your class (every year)');
        await page.locator('.st-year').last().click();
        await screen(page, 'Pick your class (answered)');
      }
      if (here === 'Make it you') {
        // Every part of every group of the character maker, on a phone held sideways too.
        const sizes = { ...SIZES, sideways: { width: 844, height: 390 } };
        const word = async (tab) => ((await tab.textContent()) ?? '').trim();
        for (const group of await page.locator('.ch-tabs > button').all()) {
          await group.click();
          const parts = await page.locator('.ch-parts > button').all();
          if (parts.length === 0) await fits(page, `/start: Make it you (${await word(group)})`, [auditMaker, auditWayOut], sizes);
          for (const part of parts) {
            await part.click();
            await fits(page, `/start: Make it you (${await word(group)}, ${await word(part)})`, [auditMaker, auditWayOut], sizes);
          }
        }
        const island = { top: 59, bottom: 34 };
        const phone = await page.context().newCDPSession(page);
        await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: island.top, topMax: island.top, bottom: island.bottom, bottomMax: island.bottom } });
        await page.setViewportSize({ width: 393, height: 852 });
        for (const [group, part] of [['face', 'mouth'], ['clothes', 'top']]) {
          await page.locator(`.ch-tabs [data-tab=${group}]`).click();
          await page.locator(`.ch-parts [data-tab=${part}]`).click();
          await sleep(500);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/maker-island-${part}.png` });
          const behind = await page.evaluate(auditIsland, island);
          check(`/start: Make it you (${part}), under an iPhone's island`, behind.length === 0, behind.join('\n       '));
        }
        await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
        await phone.detach();
        await page.setViewportSize(SIZES.phone);
        // And starting it from a photo, one screen at a time (docs/CHARACTER.md §4a).
        await page.locator('.ch-tabs > button').first().click();
        await page.getByRole('button', { name: 'Your photo' }).click();
        const file = page.locator('.ch-selfie input[type=file]').last();
        await file.setInputFiles({ name: 'words.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
        await page.locator('.ch-selfie .ac-notice').waitFor();
        await fits(page, '/start: Start from a photo (one that will not open)', [auditWayOut], sizes);
        await file.setInputFiles({ name: 'painted.png', mimeType: 'image/png', buffer: paintedPhoto() });
        await page.locator('.ch-frame--fit').waitFor();
        await fits(page, '/start: Fit your face in the oval', [auditWayOut], sizes);
        await page.getByRole('button', { name: 'Use this' }).click();
        await page.locator('.ch-offered').waitFor();
        await fits(page, '/start: Who is closest?', [auditWayOut], sizes);
        await page.locator('.ch-selfie').getByRole('button', { name: 'Close' }).click();
      }
      await page.locator('.st-slide:not([inert]) .st-step, .ch-lead').getByRole('button', { name: /Skip|Continue/ }).first().click();
    }
    check('first run was walked to its last screen', seen.at(-1) === 'the last screen' || seen.at(-1) === 'Verify your phone', seen.join(' > '));
    const startPictures = await brokenPictures();
    check('/start, every step: every picture loads', startPictures.length === 0, startPictures.slice(0, 6).join('\n       '));
    await page.close();

    // An account from before Afterclass was 18 and over, and one of those that had said it is under 18 (ADR-0059).
    for (const [name, minor, heading] of [['an older account', false, 'Afterclass is 18 and over.'], ['an older account under 18', true, 'Afterclass is now 18 and over.']]) {
      const back = await player.newPage();
      await back.route('**/api/v1/account', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const real = await (await route.fetch()).json();
        return route.fulfill({ json: { ...real, details: { ...real.details, age: minor ? 'minor' : 'adult', ageLine: false } } });
      });
      await open(back, `${WEB}/start`);
      await back.getByRole('heading', { name: heading }).waitFor();
      await screen(back, `the 18 and over line, ${name}`);
      await back.close();
    }
  }
} finally {
  await browser.close();
  await db.end();
}

console.log(failed === 0 ? `layout e2e: ${routes.length} pages, ${walked} screens, all fit` : `layout e2e: ${failed} checks failed over ${walked} screens (a screen that does not fit, or a picture that did not load)`);
process.exit(failed === 0 ? 0 : 1);
