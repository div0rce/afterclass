// Afterclass — the seven pregame games for the look check (docs/PARTY.md §6b names each one's doc). Like
// phones.mjs, the server's answer is written here and the clock is stopped, so what is photographed is how
// each state is drawn. That the real server gives these states is walked by scripts/e2e-pregame.mjs.
import { LONG, NOW, PEOPLE, after, flow, room } from './phones.mjs';

const MIN = 60_000;
const some = (count) => PEOPLE.slice(0, count);

// ---- Read the Room -------------------------------------------------------------------------------------
const readroom = (count, more) => room(count, 'readroom', { phase: 'guess', endsAt: NOW + 9_000, turn: 2, turns: count, on: LONG, line: ['Would text their ex', 'Blocked them in the parking lot'], yours: false, skips: 0, mine: null, locked: [], spot: null, drops: [], scores: some(count).map((handle) => ({ handle, score: 3 })), you: {}, ...more });
const readroomScreens = [
  ['on the spot', () => readroom(6, { phase: 'place', on: 'lookactive', yours: true, skips: 2, endsAt: NOW + 20_000 })],
  ['waiting for them', () => readroom(6, { phase: 'place', endsAt: NOW + 20_000 })],
  ['guessing', () => readroom(6, {})],
  ['guessed', () => readroom(12, { mine: 62, locked: ['lookactive', 'lookpal', 'lookmate'] })],
  ['where they were', () => readroom(12, { phase: 'show', mine: 62, spot: 70, drops: some(12).filter((h) => h !== LONG).map((handle, i) => ({ handle, x: [62, 68, 71, 20, 24, 90, 50, 69, 5, 99, 40][i], points: i === 2 ? 3 : i < 2 ? 1 : 0 })) })],
];
const readroomEnds = [
  ['who read whom', () => after(12, 'readroom', false, { best: { a: 'lookactive', b: LONG, off: 4 }, worst: { a: 'lookpal', b: 'lookmate', off: 71 }, scores: some(12).map((handle, i) => ({ handle, score: 14 - i })) })],
  ['nobody paired', () => after(3, 'readroom', false, { best: null, worst: null, scores: some(3).map((handle) => ({ handle, score: 0 })) })],
];

// ---- Due at 11:59 --------------------------------------------------------------------------------------
const piece = (id, part, flew) => ({ id, part, ...(flew ? { flew } : {}) });
const due = (count, you, more = {}) =>
  room(count, 'due', {
    phase: 'work', round: 1, endsAt: NOW + 64_000, time: 100_000, misses: 0, grades: ['B+'],
    group: some(count).map((handle, i) => ({ handle, have: [1, 2, 3, 0, 1, 2, 3, 0][i], dark: false, pressed: false })), ...more,
    you: you && { seat: 0, part: 2, pieces: [], charger: false, dies: null, deadUntil: null, ...you },
  });
const dueScreens = [
  ['your part', () => due(4, {}, { phase: 'ready', endsAt: NOW + 4_000, round: 0, grades: [] })],
  ['a full screen', () => due(8, { pieces: [piece(1, 0), piece(2, 4), piece(3, 7), piece(4, 1)] })],
  ['the charger and a battery', () => due(4, { pieces: [piece(1, 0)], charger: true, dies: NOW + 7_000 })],
  ['dead', () => due(4, { pieces: [piece(1, 0)], deadUntil: NOW + 6_000 })],
  ['submit', () => due(8, {}, { phase: 'submit', endsAt: NOW + 9_000, group: some(8).map((handle, i) => ({ handle, have: 3, dark: false, pressed: i % 2 === 1 })) })],
  ['the grade', () => due(4, {}, { phase: 'grade', endsAt: NOW + 5_000, grades: ['B+', 'A'] })],
  ['late', () => due(4, {}, { phase: 'grade', endsAt: NOW + 5_000, grades: ['B+', 'F'] })],
  ['watching', () => due(4, null)],
];
const dueEnds = [['the GPA', () => after(4, 'due', true, { grades: ['B+', 'A', 'C', 'F'], gpa: 2.38 })]];

// ---- Snitch --------------------------------------------------------------------------------------------
const snitch = (count, you, more = {}) => room(count, 'snitch', { phase: 'night', endsAt: NOW + 47 * MIN, people: some(count), picks: 'lookactive', buzzes: [NOW + 6 * MIN], ...more, you: you && { seat: 0, picking: false, mission: 3, seen: false, watching: [{ id: 2, what: 7 }], ...you } });
const snitchScreens = [
  ['how long', () => snitch(6, { picking: true, mission: null, watching: [] }, { phase: 'set', endsAt: NOW + 2 * MIN, buzzes: [] })],
  ['somebody else picks', () => snitch(6, { mission: null, watching: [] }, { phase: 'set', picks: LONG, endsAt: NOW + 2 * MIN, buzzes: [] })],
  ['the night', () => snitch(12, {})],
  ['seen', () => snitch(12, { seen: true, watching: [] })],
  ['a third to catch', () => snitch(6, { watching: [{ id: 2, what: 7 }, { id: 3, what: 11 }, { id: 4, what: 20 }] })],
  ['watching', () => snitch(6, null)],
];
const snitchEnds = [['the night is over', () => after(12, 'snitch', false, { scores: some(12).map((handle, i) => ({ handle, did: 9 - i < 0 ? 0 : 9 - i, saw: i % 2 })) })]];

// ---- Fire Alarm ----------------------------------------------------------------------------------------
const fire = (count, you, more = {}) => room(count, 'firealarm', { phase: 'live', round: 2, endsAt: 0, most: count > 6 ? 2 : 3, heat: 2, on: LONG, n: 3, last: null, people: some(count).map((handle, i) => ({ handle, lives: [2, 1, 2, 0][i % 4], dark: false })), ...more, you: you && { seat: 0, alarm: null, to: [], smokeUntil: 0, shot: false, ...you } });
const ring = (job, more = {}) => ({ alarm: { job, off: job === 'switches' ? [0, 2, 3] : [], done: false, ...more } });
const fireScreens = [
  ['get ready', () => fire(6, {}, { phase: 'ready', endsAt: NOW + 3_000, on: null, heat: 0 })],
  ['somebody has it', () => fire(12, {})],
  ['the switches', () => fire(6, ring('switches'), { on: 'lookactive', heat: 0 })],
  ['the detector', () => fire(6, ring('cover'), { on: 'lookactive', heat: 2 })],
  ['both corners', () => fire(6, ring('corners'), { on: 'lookactive', heat: 4 })],
  ['throw it', () => fire(12, { ...ring('cover', { done: true }), to: [2, 4, 5, 6, 8, 9, 10] }, { on: 'lookactive', heat: 3 })],
  ['smoked', () => fire(6, { ...ring('switches'), smokeUntil: NOW + 3_000 }, { on: 'lookactive' })],
  ['it went off', () => fire(12, {}, { phase: 'boom', endsAt: NOW + 3_000, last: LONG, on: null, heat: 4 })],
  ['out, with smoke left', () => fire(6, { shot: true, to: [0, 1, 2, 4, 5].filter((i) => i !== 0) })],
  ['watching', () => fire(3, null)],
];
const fireEnds = [['the last one', () => after(12, 'firealarm', false, { order: some(12) })]];

// ---- On Trial ------------------------------------------------------------------------------------------
const trial = (part, more = {}) => room(6, 'ontrial', { phase: 'charge', endsAt: NOW + 6_000, n: 2, cases: 6, accused: LONG, roast: 'lookpal', defend: 'lookmate', charge: 0, jury: 3, voted: 0, verdict: null, ...more, you: part && { part, vote: null, canSwap: false, ...more.you } });
const trialScreens = [
  ['the charge', () => trial('accused', { accused: 'lookactive', roast: LONG, you: { canSwap: true } })],
  ['your roast', () => trial('roast', { phase: 'roast', roast: 'lookactive', endsAt: NOW + 15_000, charge: 5 })],
  ['somebody defends', () => trial('jury', { phase: 'defend', defend: LONG, accused: 'lookpal', roast: 'lookmate', endsAt: NOW + 15_000, charge: 9 })],
  ['the vote', () => trial('jury', { phase: 'vote', endsAt: NOW + 9_000 })],
  ['voted', () => trial('jury', { phase: 'vote', endsAt: NOW + 9_000, voted: 1, you: { vote: true } })],
  ['guilty', () => trial('jury', { phase: 'verdict', voted: 3, verdict: { guilty: true, yes: 3, no: 0 } })],
  ['innocent', () => trial(null, { phase: 'verdict', voted: 3, verdict: { guilty: false, yes: 1, no: 2 } })],
];
const trialEnds = [['court is over', () => after(8, 'ontrial', false, { scores: some(8).map((handle, i) => ({ handle, score: 6 - i, walked: i === 7 ? null : i % 2 === 0 })) })]];

// ---- Wrong Stop ----------------------------------------------------------------------------------------
const bus = (duties, more = {}) => room(6, 'wrongstop', { phase: 'drive', leg: 3, endsAt: 0, made: 3, strikes: 1, dents: 0, crashedAt: 0, last: 'made', crew: some(6), duties, ...more });
const ROAD = [{ at: NOW + 1_800, open: 0 }, { at: NOW + 4_800, open: null }];
const SIGNS = [{ at: NOW + 2_500, stop: 7 }, { at: NOW + 9_000, stop: 3 }];
const ABOARD = [[0, 4], [2, 5]];
const busScreens = [
  ['your places', () => bus(['wheel', 'who', 'where'], { phase: 'swap', endsAt: NOW + 5_000, leg: 0, made: 0, strikes: 0, last: null })],
  ['the wrong stop', () => bus(['cord'], { phase: 'swap', endsAt: NOW + 3_000, last: 'early', strikes: 2 })],
  ['the wheel', () => bus(['wheel'], { lane: 1 })],
  ['the road', () => bus(['near', 'far'], { road: ROAD })],
  ['a goose', () => bus(['near', 'horn'], { road: [{ at: NOW + 1_500, open: null }] })],
  ['the cord', () => bus(['cord'], { aboard: ABOARD, pulled: false })],
  ['stop requested', () => bus(['cord', 'horn'], { aboard: ABOARD, pulled: true })],
  ['the next stop', () => bus(['doors'], { signs: SIGNS })],
  ['the doors', () => bus(['doors'], { phase: 'doors', endsAt: NOW + 4_000, signs: [{ at: NOW - 200, stop: 7 }] })],
  ['the list', () => bus(['who', 'where'], { rider: 4, stop: 7 })],
  ['who, and the wheel', () => bus(['who', 'wheel'], { rider: 3, lane: 0 })],
  ['three places', () => bus(['near', 'far', 'where', 'horn'], { road: ROAD, stop: 9 })],
  ['a crash', () => bus(['wheel'], { lane: 2, crashedAt: NOW - 100 })],
  ['watching', () => bus([])],
];
const busEnds = [['the end of the line', () => after(6, 'wrongstop', true, { made: 12, last: 'missed' })], ['one stop', () => after(3, 'wrongstop', true, { made: 1, last: 'door' })]];

// ---- Noise Complaint -----------------------------------------------------------------------------------
const noise = (count, you, more = {}) => room(count, 'noise', { phase: 'beat', endsAt: NOW + 9_000, round: 1, rounds: count, people: some(count), downbeat: NOW - 1_000, step: 300, voted: 0, choices: null, faker: null, reveal: null, ...more, you: you && { seat: 0, fake: false, beat: [0, 3, 4, 6], vote: null, ...you } });
const FOUR = [[0, 3, 4, 6], [0, 2, 4, 7], [0, 1, 4, 6], [0, 3, 5, 6]];
const noiseScreens = [
  ['your beat', () => noise(6, {}, { phase: 'ready', endsAt: NOW + 4_000, downbeat: NOW + 4_000 })],
  ['no beat', () => noise(6, { fake: true, beat: null }, { phase: 'ready', endsAt: NOW + 4_000, downbeat: NOW + 4_000 })],
  ['playing', () => noise(6, {})],
  ['faking', () => noise(6, { fake: true, beat: null })],
  ['the vote', () => noise(10, {}, { phase: 'vote', voted: 4 })],
  ['voted', () => noise(10, { vote: 1 }, { phase: 'vote', voted: 5 })],
  ['caught, which one', () => noise(6, { fake: true, beat: null }, { phase: 'steal', choices: FOUR, faker: 'lookactive' })],
  ['they are caught', () => noise(6, {}, { phase: 'steal', faker: LONG })],
  ['away with it', () => noise(10, {}, { phase: 'show', faker: LONG, reveal: { beat: FOUR[0], stole: null, votes: some(10).map((handle, i) => ({ handle, votes: i < 3 ? 3 : 0 })) } })],
  ['watching', () => noise(6, null)],
];
const noiseEnds = [['lights out', () => after(10, 'noise', false, { scores: some(10).map((handle, i) => ({ handle, score: 9 - i })) })]];

// ---- The room with everything switched on --------------------------------------------------------------
const ALL = ['kitchen', 'passback', 'spacebus', 'readroom', 'due', 'snitch', 'firealarm', 'ontrial', 'wrongstop', 'noise'].map((id) => ({ id, minPlayers: 2, maxPlayers: 12 }));

/** The states by game, for scripts/e2e-layout-style checks and for looking at one alone. */
export const PREGAME = [
  flow('The room', '.pty-stage', [['all ten games', () => room(4, null, null, { games: ALL })]]),
  flow('Read the Room', '.rr, .gk-end', [...readroomScreens, ...readroomEnds]),
  flow('Due at 11:59', '.du, .gk-end', [...dueScreens, ...dueEnds]),
  flow('Snitch', '.sn, .gk-end', [...snitchScreens, ...snitchEnds]),
  flow('Fire Alarm', '.fa, .gk-end', [...fireScreens, ...fireEnds]),
  flow('On Trial', '.ot, .gk-end', [...trialScreens, ...trialEnds]),
  flow('Wrong Stop', '.rs, .gk-end', [...busScreens, ...busEnds]),
  flow('Noise Complaint', '.nc, .gk-end', [...noiseScreens, ...noiseEnds]),
];
