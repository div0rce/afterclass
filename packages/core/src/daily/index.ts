// @quad/core/daily — the daily game (docs/DAILY.md, ADR-0029): name something true that few other
// players on your campus will say. Pure rules: how a typed answer is matched to a prompt's list, what
// an answer is worth given how many players gave it, and how a day is settled. No I/O and no clock;
// the API stores plays and calls these, and the browser shows what they return.
//
// Every number a player sees comes out of this file from stored plays (ADR-0015): the same plays
// always settle to the same points, and an independent scorer checks that in CI (daily-settle.test.ts).

/** Prompts in one day's game. */
export const PROMPTS_PER_DAY = 5;
/** Of those, how many ask for an opinion. The rest ask for a fact. */
export const OPINION_PROMPTS_PER_DAY = 1;
/** Seconds a player has for one prompt, kept by the server from the moment it sends the prompt. An operator may set another length. */
export const SECONDS_PER_PROMPT = 10;
/** The shortest and longest clock an operator may set: enough to type an answer on a phone, never a wait. */
export const MIN_SECONDS_PER_PROMPT = 5;
export const MAX_SECONDS_PER_PROMPT = 60;

/** The last seconds of a clock, when the page warns the player: the final three tenths, never under two seconds. */
export function lowSeconds(seconds: number): number {
  return Math.max(2, Math.round(seconds * 0.3));
}

/** The clock for one prompt from an operator's setting. Anything but a whole number in range is the default. */
export function promptSeconds(setting: unknown): number {
  return typeof setting === 'number' && Number.isInteger(setting) && setting >= MIN_SECONDS_PER_PROMPT && setting <= MAX_SECONDS_PER_PROMPT ? setting : SECONDS_PER_PROMPT;
}
/** How long after the deadline an answer still counts: the time a request spends on the network. */
export const ANSWER_GRACE_MS = 2_000;
/** Longest answer a player may type. */
export const MAX_ANSWER_LENGTH = 60;
/** An answer everyone gave is worth this; a unique one is worth `MAX_POINTS`. */
export const MIN_POINTS = 10;
export const MAX_POINTS = 100;
/** Fewest listed answers a prompt needs before it can be approved. */
export const MIN_ANSWERS = 12;
/**
 * Small-campus smoothing for the score shown before the day settles: each answer's share is pulled
 * toward its expected share as if this many more players had answered. The settled score does not use it.
 */
export const SMOOTHING_PLAYERS = 20;
/** A prompt is worth keeping when its answers spread at least this widely (bits of entropy)... */
export const KEEP_ENTROPY_BITS = 3;
/** ...and its most common answer stays under this share. */
export const KEEP_TOP_SHARE = 0.4;
/**
 * Fewest listed answers a prompt must have been given before the check says anything. Under it the
 * spread is noise: 3 bits needs eight different answers, so a quiet day would retire every prompt.
 */
export const KEEP_MIN_GIVEN = 30;
/**
 * Fewest counted players who must have finished before a provisional place is shown or shared. Under
 * it "top N%" says nothing: the first to finish would be the top 100%.
 */
export const PLACE_MIN_PLAYERS = 5;

export type PromptKind = 'fact' | 'opinion';
/**
 * Where a prompt stands. `draft` and `approved` are staff's. `proven` is set only by the entropy check
 * when a prompt's day settles; the same check retires a prompt that failed it. Staff may retire any.
 */
export type PromptStatus = 'draft' | 'approved' | 'proven' | 'retired';
/** What the entropy check made of a prompt's day: it passed, it failed, or too few answered to say. */
export type PromptCheck = 'proven' | 'retired' | 'thin';

/** One listed answer of a prompt: the name shown, and other spellings that mean it. */
export interface ListedAnswer {
  readonly id: string;
  readonly label: string;
  readonly aliases: readonly string[];
}

// ---- Matching a typed answer ---------------------------------------------------------------------

/**
 * A typed answer reduced to what is compared: lower case, accents and punctuation dropped, "&" read
 * as "and", a leading "the" dropped, spaces collapsed. "The  Yard!" and "yard" are the same answer.
 */
export function normalize(text: string): string {
  const plain = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.startsWith('the ') ? plain.slice(4) : plain;
}

/** Typos forgiven in an answer of this length: none in a short one, where a typo is another word. */
export function typosAllowed(length: number): number {
  if (length < 5) return 0;
  return length < 9 ? 1 : 2;
}

/** Edits between two strings, counting a swap of neighbours as one (optimal string alignment). Stops counting past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, (prev2[j - 2] as number) + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] as number;
}

const digits = (text: string): string => text.replace(/[^0-9]+/g, ' ').trim();

/**
 * The listed answer a typed one means, or null. An exact match on the name or an alias wins. Failing
 * that, the one listed answer within the typo allowance, when no other listed answer is as close: a
 * typo that could be two answers is neither. Numbers are never forgiven ("route 18" is not "route 8").
 */
export function matchAnswer(typed: string, answers: readonly ListedAnswer[]): ListedAnswer | null {
  const key = normalize(typed);
  if (key.length === 0) return null;
  let best: ListedAnswer | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  let tied = false;
  for (const answer of answers) {
    let distance = Number.POSITIVE_INFINITY;
    for (const spelling of [answer.label, ...answer.aliases]) {
      const candidate = normalize(spelling);
      if (candidate.length === 0) continue;
      if (candidate === key) return answer;
      const allowed = typosAllowed(Math.min(candidate.length, key.length));
      if (allowed === 0 || digits(candidate) !== digits(key)) continue;
      const d = editDistance(key, candidate, allowed);
      if (d <= allowed && d < distance) distance = d;
    }
    if (distance < bestDistance) {
      best = answer;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance && Number.isFinite(distance)) {
      tied = true;
    }
  }
  return tied ? null : best;
}

// ---- Rarity points -------------------------------------------------------------------------------

/**
 * Points for an answer with share `share` of a field of `field` players: the answer's surprise,
 * ln(1/share), over the most surprise possible in that field, ln(field), scaled from MIN_POINTS (an
 * answer everyone gave) to MAX_POINTS (a unique one). The scale means the same with 150 players or 15,000.
 */
function pointsFor(share: number, field: number): number {
  if (!(share > 0) || !(field > 1)) return MAX_POINTS;
  const surprise = Math.log(1 / Math.min(1, share)) / Math.log(field);
  return Math.round(MIN_POINTS + (MAX_POINTS - MIN_POINTS) * Math.min(1, Math.max(0, surprise)));
}

/**
 * The settled points of a listed answer that `count` of the day's `players` gave (the player included).
 * A unique answer is worth 100 and an answer everyone gave 10; with one player the answer is unique.
 */
export function rarityPoints(count: number, players: number): number {
  if (!Number.isInteger(count) || !Number.isInteger(players) || count < 1 || players < count) throw new RangeError('rarity points need 1 <= count <= players');
  if (players === 1) return MAX_POINTS;
  return pointsFor(count / players, players);
}

/**
 * The provisional points shown when a player finishes, before the day is over: the same scale, with
 * the answer's share smoothed toward `expectedShare` as if SMOOTHING_PLAYERS more players had answered,
 * so the first answer of the morning does not look unique by accident. `count` and `players` include
 * the player. The settled score replaces it at the end of the day.
 */
export function provisionalPoints(count: number, players: number, expectedShare: number): number {
  if (!Number.isInteger(count) || !Number.isInteger(players) || count < 1 || players < count) throw new RangeError('provisional points need 1 <= count <= players');
  const q = Math.min(1, Math.max(0, expectedShare));
  const field = players + SMOOTHING_PLAYERS;
  return pointsFor((count + SMOOTHING_PLAYERS * q) / field, field);
}

/** The share a listed answer is expected to take before anyone has played: one of the list's answers, evenly. */
export const expectedShare = (listedAnswers: number): number => (listedAnswers > 0 ? 1 / listedAnswers : 1);

// ---- Settling a day ------------------------------------------------------------------------------

/** One player's go at one prompt, as stored. `answerId` is null for no answer, a late one or an unlisted one. */
export interface StoredPlay {
  readonly runId: string;
  readonly promptId: string;
  readonly answerId: string | null;
  /** False for a load-test account: it is scored against the real players and never counted among them. */
  readonly counted: boolean;
}

export interface SettledPlay {
  readonly runId: string;
  readonly promptId: string;
  readonly points: number;
}

/** What a prompt's day looked like once everyone had played: the numbers the keep-or-retire rule reads. */
export interface PromptStats {
  readonly promptId: string;
  /** Counted players who were sent the prompt. */
  readonly players: number;
  /** Counted players per listed answer given. */
  readonly counts: Readonly<Record<string, number>>;
  /** Spread of the listed answers given, in bits. */
  readonly entropyBits: number;
  /** The most common answer's share of the listed answers given (0 when none were). */
  readonly topShare: number;
  /** What the entropy check says of those numbers. */
  readonly check: PromptCheck;
}

/** Spread of a set of counts in bits: H = −Σ p log₂ p. Eight equally common answers are 3 bits. */
export function entropyBits(counts: readonly number[]): number {
  const total = counts.reduce((sum, c) => sum + c, 0);
  if (total <= 0) return 0;
  let h = 0;
  for (const c of counts) if (c > 0) h -= (c / total) * Math.log2(c / total);
  return h;
}

/** Whether a prompt that has run is worth running again: spread wide enough and no answer dominating. */
export function keepPrompt(stats: Pick<PromptStats, 'entropyBits' | 'topShare'>): boolean {
  return stats.entropyBits >= KEEP_ENTROPY_BITS && stats.topShare < KEEP_TOP_SHARE;
}

/**
 * The entropy check on a prompt that has run (docs/DAILY.md §3): `proven` when its answers spread wide
 * enough with none dominating, `retired` when they did not, `thin` when too few listed answers were
 * given to tell either way.
 */
export function checkPrompt(stats: Pick<PromptStats, 'entropyBits' | 'topShare'> & { readonly given: number }): PromptCheck {
  if (stats.given < KEEP_MIN_GIVEN) return 'thin';
  return keepPrompt(stats) ? 'proven' : 'retired';
}

/**
 * Settle a day from every stored play of it. A prompt's field is the counted players who were sent
 * it; a listed answer is worth `rarityPoints(players who gave it, field)`; anything else is worth 0.
 * A play that is not counted (a load-test account) is scored as if it were one more player.
 */
export function settleDay(plays: readonly StoredPlay[]): { readonly plays: SettledPlay[]; readonly prompts: PromptStats[] } {
  const fields = new Map<string, { players: number; counts: Map<string, number> }>();
  for (const play of plays) {
    let field = fields.get(play.promptId);
    if (!field) fields.set(play.promptId, (field = { players: 0, counts: new Map() }));
    if (!play.counted) continue;
    field.players += 1;
    if (play.answerId !== null) field.counts.set(play.answerId, (field.counts.get(play.answerId) ?? 0) + 1);
  }
  const settled = plays.map((play): SettledPlay => {
    const field = fields.get(play.promptId) as { players: number; counts: Map<string, number> };
    if (play.answerId === null) return { runId: play.runId, promptId: play.promptId, points: 0 };
    const extra = play.counted ? 0 : 1;
    return { runId: play.runId, promptId: play.promptId, points: rarityPoints((field.counts.get(play.answerId) ?? 0) + extra, field.players + extra) };
  });
  const prompts = [...fields].map(([promptId, field]): PromptStats => {
    const counts = [...field.counts.values()];
    const given = counts.reduce((sum, c) => sum + c, 0);
    const spread = { entropyBits: entropyBits(counts), topShare: given > 0 ? Math.max(...counts) / given : 0 };
    return { promptId, players: field.players, counts: Object.fromEntries(field.counts), ...spread, check: checkPrompt({ ...spread, given }) };
  });
  return { plays: settled, prompts };
}

// ---- Tickets -------------------------------------------------------------------------------------

/** Tickets for a settled score: a share of `most` in proportion to the score out of the day's maximum. */
export function scoreTickets(score: number, most: number, prompts: number = PROMPTS_PER_DAY): number {
  const top = prompts * MAX_POINTS;
  return Math.floor((most * Math.min(top, Math.max(0, score))) / top);
}

// ---- Sharing -------------------------------------------------------------------------------------

/** How rare an answer was, from 0 (nothing) to 4 (almost nobody said it). The page colors a tile by it. */
export function tier(points: number): 0 | 1 | 2 | 3 | 4 {
  if (points >= 90) return 4;
  if (points >= 70) return 3;
  if (points >= 40) return 2;
  if (points > 0) return 1;
  return 0;
}

const SQUARES = ['⬛', '🟨', '🟩', '🟦', '🟪'] as const;

/** One square per prompt, by what the answer was worth. */
export function square(points: number): string {
  return SQUARES[tier(points)];
}

/** The share of counted players a rank beats or ties, as "top N%": rank 1 of 200 is the top 1%. */
export function topPercent(rank: number, players: number): number {
  if (players <= 0 || rank <= 0) return 100;
  return Math.min(100, Math.max(1, Math.ceil((100 * rank) / players)));
}

/** The share worth saying: the better half only. "Top 100%" is last place, so below that the place is said ("#9 of 12"). */
export function topShare(rank: number, players: number): number | undefined {
  const top = topPercent(rank, players);
  return top <= 50 ? top : undefined;
}

/**
 * The text a player shares: the day, a square per prompt, the score and where it placed on campus.
 * Before the day settles the place is the one held so far, and the line says so. Never the answers.
 */
export function shareText(result: { readonly dayLabel: string; readonly points: readonly number[]; readonly score: number; readonly topPercent?: number | undefined; readonly settled?: boolean | undefined; readonly campus: string }): string {
  const lines = [`Afterclass Daily · ${result.dayLabel}`, `${result.points.map(square).join('')} ${result.score}`];
  if (result.topPercent !== undefined) lines.push(`Top ${result.topPercent}% at ${result.campus}${result.settled === false ? ' so far' : ''}`);
  return lines.join('\n');
}

/**
 * A place among `scores` (every counted player's score, the player's own included): one more than the
 * number who scored higher, so a tie shares the better place. Undefined under `least` players.
 */
export function placeAmong(score: number, scores: readonly number[], least = 1): { readonly rank: number; readonly players: number; readonly topPercent: number } | undefined {
  if (scores.length < Math.max(1, least)) return undefined;
  const rank = 1 + scores.filter((other) => other > score).length;
  return { rank, players: scores.length, topPercent: topPercent(rank, scores.length) };
}

// ---- What the API sends --------------------------------------------------------------------------

/** The prompt a player is on. The clock is the server's: `deadline` is when it stops taking the answer. */
export interface DailyPromptView {
  /** 1-based place in the day. */
  readonly position: number;
  readonly of: number;
  readonly kind: PromptKind;
  readonly text: string;
  readonly deadline: string;
  readonly seconds: number;
}

/** One prompt of a finished game, as its player sees it. */
export interface DailyAnswerView {
  readonly position: number;
  readonly kind: PromptKind;
  readonly prompt: string;
  /** What the player typed, as compared; null when they gave no answer in time. */
  readonly typed: string | null;
  /** The listed answer it was matched to; null when unlisted or unanswered. */
  readonly answer: string | null;
  /** Typed, in time, and not on the list: it scores 0 and waits for review. */
  readonly unlisted: boolean;
  /** The answer was unlisted when played and was added to the list before the day settled. */
  readonly addedLate: boolean;
  readonly points: number;
  /** Counted players who gave this answer, and who were sent the prompt. Settled days only. */
  readonly count?: number;
  readonly players?: number;
}

/** A finished game. Provisional until the day settles at the campus's midnight. */
export interface DailyResult {
  readonly day: string;
  readonly settled: boolean;
  readonly score: number;
  readonly answers: readonly DailyAnswerView[];
  /** Counted players that day (settled) or so far (provisional). */
  readonly players: number;
  /**
   * Place among counted players and the "top N%" it makes. Final on a settled day. Before that it is
   * the place held so far among finished games, sent once `PLACE_MIN_PLAYERS` have finished.
   */
  readonly rank?: number;
  readonly topPercent?: number;
  /** Tickets this game paid: for playing, and (once settled) for the score. */
  readonly tickets: { readonly play: number; readonly score: number | null };
  readonly share: string;
}

export type DailyStatus = 'closed' | 'ready' | 'playing' | 'done';

/** Everything the daily page needs. `closed`: the game is off here, or today has no approved prompts. */
export interface DailyState {
  readonly status: DailyStatus;
  readonly day: string;
  /** When today's game closes and settles: the campus's next midnight. */
  readonly closesAt: string;
  readonly campus: string;
  readonly prompts: number;
  readonly seconds: number;
  /** Playing as a guest: nothing is kept, ranked or counted until a campus account claims it. */
  readonly guest: boolean;
  readonly prompt?: DailyPromptView;
  readonly result?: DailyResult;
  /** What playing pays here, from the reward table. */
  readonly pays: { readonly play: number; readonly scoreMax: number };
}

/** What answering returns: how the answer was read, then the next prompt or the finished game. */
export interface DailyAnswerResponse {
  /** The listed answer the typed one was matched to, or null. */
  readonly matched: string | null;
  readonly late: boolean;
  readonly state: DailyState;
}

/** One answer's share of a settled prompt: what the campus said. */
export interface DailySplitRow {
  readonly answer: string;
  readonly count: number;
}

/** A settled day for everyone on campus: each prompt and how its answers split. Counts only, no names. */
export interface DailyDayView {
  readonly day: string;
  readonly players: number;
  readonly prompts: ReadonlyArray<{ readonly position: number; readonly kind: PromptKind; readonly text: string; readonly players: number; readonly split: readonly DailySplitRow[] }>;
}

export type DailyBoardScope = 'campus' | 'friends' | 'crew';

export interface DailyBoardRow {
  readonly rank: number;
  readonly handle: string;
  readonly score: number;
  readonly you: boolean;
}

/** A settled day's standings in one scope. Only players a board may show (docs/LEADERBOARDS.md). */
export interface DailyBoard {
  readonly day: string;
  readonly scope: DailyBoardScope;
  readonly rows: readonly DailyBoardRow[];
  readonly you: DailyBoardRow | null;
}

// ---- Staff: the prompt bank ----------------------------------------------------------------------

export interface DailyPromptDraft {
  readonly kind: PromptKind;
  readonly text: string;
  readonly answers: ReadonlyArray<{ readonly label: string; readonly aliases?: readonly string[] }>;
}

export interface DailyPromptRow {
  readonly id: string;
  readonly kind: PromptKind;
  readonly text: string;
  readonly status: PromptStatus;
  readonly answers: readonly ListedAnswer[];
  /** The last day it ran, and what that day measured. */
  readonly lastDay: string | null;
  readonly players: number | null;
  readonly entropyBits: number | null;
  readonly topShare: number | null;
  /** What the entropy check made of its day, whatever staff did with the prompt since. Null until that day has settled. */
  readonly check: PromptCheck | null;
}

/** One campus day of the game in counts, for staff: each step, and games begun from a tagged link by source. */
export interface DailyDayCounts {
  readonly day: string;
  readonly steps: Readonly<Record<string, number>>;
  readonly sources: Readonly<Record<string, number>>;
}

/** A prompt as a draft again: its text and every listed answer with its spellings, ready to save as a new prompt. */
export function asDraft(p: { readonly kind: PromptKind; readonly text: string; readonly answers: readonly ListedAnswer[] }): DailyPromptDraft {
  return { kind: p.kind, text: p.text, answers: p.answers.map((a) => (a.aliases.length > 0 ? { label: a.label, aliases: [...a.aliases] } : { label: a.label })) };
}

/** Most prompts one saved bank holds: about three years of days. */
export const BANK_MOST = 5000;

/** Most answers one prompt lists, in a draft and after the review queue has added to it. */
export const MAX_ANSWERS = 400;

/** Most other spellings one listed answer holds, in a draft and after the review queue has added to it. */
export const MAX_ALIASES = 20;

/** Why a draft cannot be saved, or null. Two listed answers must never read as the same answer. */
export function draftProblem(draft: DailyPromptDraft): string | null {
  if (draft.kind !== 'fact' && draft.kind !== 'opinion') return 'kind is "fact" or "opinion".';
  const text = draft.text.trim();
  if (text.length < 8 || text.length > 140) return 'A prompt is 8 to 140 characters.';
  if (!Array.isArray(draft.answers) || draft.answers.length < 2 || draft.answers.length > MAX_ANSWERS) return `A prompt lists 2 to ${MAX_ANSWERS} answers.`;
  const seen = new Map<string, string>();
  for (const answer of draft.answers as ReadonlyArray<DailyPromptDraft['answers'][number] | null>) {
    if (answer === null || typeof answer !== 'object') return 'An answer is { label, aliases }.';
    const label = typeof answer.label === 'string' ? answer.label.trim() : '';
    if (label.length === 0 || label.length > MAX_ANSWER_LENGTH) return `An answer is 1 to ${MAX_ANSWER_LENGTH} characters.`;
    const aliases = answer.aliases ?? [];
    if (!Array.isArray(aliases) || aliases.length > MAX_ALIASES || aliases.some((a) => typeof a !== 'string' || a.length > MAX_ANSWER_LENGTH)) return `"${label}" has a bad alias list.`;
    for (const spelling of [label, ...aliases]) {
      const key = normalize(spelling);
      if (key.length === 0) return `"${spelling}" has nothing to match once punctuation is dropped.`;
      const other = seen.get(key);
      if (other !== undefined && other !== label) return `"${spelling}" is listed under both "${other}" and "${label}".`;
      seen.set(key, label);
    }
  }
  return null;
}

/** An unlisted answer waiting for a person: what was typed for which prompt, and by how many players. */
export interface DailyReviewRow {
  readonly promptId: string;
  readonly prompt: string;
  readonly typed: string;
  readonly players: number;
  readonly day: string;
  /** The prompt's listed answers, to add the typed one to as another spelling. */
  readonly answers: ReadonlyArray<{ readonly id: string; readonly label: string }>;
}

/** How deep the approved bank is: days of play left at the current rate, by the scarcer kind. */
export function daysOfPrompts(approvedUnused: { readonly fact: number; readonly opinion: number }): number {
  const fact = Math.floor(approvedUnused.fact / (PROMPTS_PER_DAY - OPINION_PROMPTS_PER_DAY));
  const opinion = Math.floor(approvedUnused.opinion / OPINION_PROMPTS_PER_DAY);
  return Math.min(fact, opinion);
}
