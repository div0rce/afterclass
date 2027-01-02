// Afterclass — the arcade's stage as the iPhone camera photographs it (scripts/ios/pictures.mjs, docs/IOS.md §1j): one row
// a picture. Somebody stands on the stage always and says the server's note from it (ADR-0066). `card` is the note, in the
// shape the server answers in; `games` is what the games file says for that picture alone; `on` is the game that puts on
// the stage, or none; `words` is what the app then says of its own stage (`Rehearsal.stood`), which the picture is held to.
// The site's test works the words out again from the site's own rule (apps/web/src/platform/native-arcade.test.ts), so no
// picture waits for a sentence the rule cannot say.

/** A next step in another game, with the longest line a game has today. */
const STEP = { kind: 'play_game', game: 'squirrels', name: 'Squirrels', line: 'Today: Hot hands. Every third tap in a row pays extra.', sub: 'Ranks start over on Jan 31.', key: 'Play Squirrels', href: '/squirrels' };
/** Two places where some of theirs were painted over, and more elsewhere. `now` keeps "12 minutes ago" true when it is read. */
const lost = (now) => ({ kind: 'territory', cells: 14, pulse: { regions: [
  { x: 104, y: 56, w: 16, h: 16, cells: 8, painters: 3, latestAt: now - 12 * 60_000 },
  { x: 32, y: 192, w: 16, h: 16, cells: 4, painters: 2, latestAt: now - 2 * 3600_000 }], more: 2 } });
/** The bracket's drawn scene on the stage in Quad's place, and a week with no game on a stage at all. */
const SCENE = { quad: { enabled: false }, bracket: { enabled: true } };
const BARE = { quad: { enabled: false }, bracket: { enabled: false } };

export const stages = (now = Date.now()) => [
  // Nothing to say: they idle. Then each thing they say for themselves, from Quad's board, which runs on behind it.
  { name: 'swift-arcade-idle', on: 'quad', card: null, words: 'you idle on quad' },
  { name: 'swift-arcade-says', on: 'quad', card: { kind: 'play_quad' }, words: 'you play_quad on quad' },
  { name: 'swift-arcade-places', on: 'quad', card: lost(now), words: 'you territory on quad, places off it' },
  { name: 'swift-arcade-plus', on: 'quad', card: { kind: 'plus_offer' }, words: 'you plus_offer on quad' },
  { name: 'swift-arcade-step', on: 'quad', card: STEP, words: 'you play_game on quad', sizes: true },
  // A sponsor's words are never theirs: the ticket is off the stage, and they idle.
  { name: 'swift-arcade-ticket', on: 'quad', card: { kind: 'sponsor_offer', id: 'look', sponsor: 'Look Burgers', text: 'Fries till late, two doors from the library.', href: '/api/v1/slots/click/look' }, words: 'you idle on quad, ticket off it' },
  // Another game's scene moves over for them, and stands on what they say.
  { name: 'swift-arcade-scene', on: 'bracket', games: SCENE, card: null, words: 'you idle on bracket' },
  { name: 'swift-arcade-scene-step', on: 'bracket', games: SCENE, card: STEP, words: 'you play_game on bracket', sizes: true },
  // No game on a stage, so nobody: the note is a band over the games.
  { name: 'swift-arcade-band', on: null, games: BARE, card: STEP, words: 'no stage, band off it' },
];
