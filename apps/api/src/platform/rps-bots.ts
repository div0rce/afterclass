// apps/api — synthetic RPS players for load and balance runs (docs/RPS.md §8). Never part of the game:
// the integration load run signs them in as synthetic accounts (excluded from every count), and the
// balance run plays them through the match machine alone.
//
// Four kinds, so a field is not all coin flips: `random` (uniform), `rocky` (rock half the time),
// `cycler` (rock, paper, scissors in turn) and `adaptive`, which learns with AdaptiveMobs' contextual
// bandit (@quad/core `banditPick`, the same port the homepage offers use): the context is the opponent's
// last move, the reward 1 for a round won and 0 otherwise, epsilon 0.1, ties broken in sorted order.
import { platform, rps } from '@quad/core';

export type BotKind = 'random' | 'rocky' | 'cycler' | 'adaptive';
export const BOT_KINDS: readonly BotKind[] = ['random', 'rocky', 'cycler', 'adaptive'];

export interface Bot {
  readonly kind: BotKind;
  /** The opponent's last move in this match, the bandit's context. */
  last: rps.Move | null;
  turn: number;
  /** context → move → rounds played with it, rounds won with it. */
  readonly stats: Map<string, Map<rps.Move, { closed: number; acted: number }>>;
}

export const makeBot = (kind: BotKind): Bot => ({ kind, last: null, turn: 0, stats: new Map() });

/** A small hash, so a seed and a turn give a fresh, repeatable draw. */
const mix = (a: number, b: number): number => {
  let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

export function choose(bot: Bot, seed: number): rps.Move {
  const r = platform.seeded(mix(seed, bot.turn))();
  bot.turn += 1;
  switch (bot.kind) {
    case 'random':
      return rps.MOVES[Math.floor(r * 3)] as rps.Move;
    case 'rocky':
      return r < 0.5 ? 'rock' : (rps.MOVES[1 + Math.floor((r - 0.5) * 4)] as rps.Move);
    case 'cycler':
      return rps.MOVES[bot.turn % 3] as rps.Move;
    case 'adaptive': {
      const ctx = bot.stats.get(bot.last ?? '-') ?? new Map();
      const stats = [...ctx.entries()].map(([action, s]) => ({ action, ...s }));
      return platform.banditPick<rps.Move>(rps.MOVES, stats, mix(seed, bot.turn)) ?? 'rock';
    }
  }
}

/** After a round: what the bot played, what the other side played. */
export function learn(bot: Bot, mine: rps.Move, theirs: rps.Move): void {
  const key = bot.last ?? '-';
  const ctx = bot.stats.get(key) ?? new Map<rps.Move, { closed: number; acted: number }>();
  const s = ctx.get(mine) ?? { closed: 0, acted: 0 };
  ctx.set(mine, { closed: s.closed + 1, acted: s.acted + (rps.beats(mine, theirs) ? 1 : 0) });
  bot.stats.set(key, ctx);
  bot.last = theirs;
}

export interface BalanceReport {
  readonly players: number;
  readonly matches: number;
  readonly moves: Readonly<Record<rps.Move, number>>;
  /** Rounds per match, draws included: mean and the longest. */
  readonly rounds: { readonly mean: number; readonly max: number };
  /** Match wins by bot kind, and matches played. */
  readonly byKind: Readonly<Record<BotKind, { readonly played: number; readonly won: number }>>;
  readonly champion: BotKind;
}

/**
 * A single-elimination bracket of `n` bots, best of `bestOf`, played through the real match machine and
 * the real bracket math. Bots always commit and reveal in time; a seed is a reproduction.
 */
export function simulate(n: number, bestOf: number, seed: number, digest: rps.Digest): BalanceReport {
  const bots = Array.from({ length: n }, (_, i) => makeBot(BOT_KINDS[i % BOT_KINDS.length] as BotKind));
  const ids = bots.map((_, i) => `bot${i}`);
  let bracket = platform.buildBracket(ids);
  let out: string[] = [];
  const moves: Record<rps.Move, number> = { rock: 0, paper: 0, scissors: 0 };
  const byKind = Object.fromEntries(BOT_KINDS.map((k) => [k, { played: 0, won: 0 }])) as Record<BotKind, { played: number; won: number }>;
  const lengths: number[] = [];
  const config = { ...rps.DEFAULT_MATCH, bestOf, maxRounds: bestOf * 3 };
  let clock = 0;
  for (let guard = 0; guard < n * 2; guard += 1) {
    const ready = bracket.filter((m) => m.status === 'ready');
    if (!ready.length) break;
    for (const m of ready) {
      const seats = [m.entryAId, m.entryBId] as [string, string];
      const pair = seats.map((id) => bots[Number(id.slice(3))] as Bot) as [Bot, Bot];
      pair.forEach((b) => (b.last = null));
      const matchId = `${seed}:${m.round}:${m.slot}`;
      let s = rps.startMatch(matchId, config, clock);
      while (s.phase !== 'done') {
        const round = rps.roundOf(s);
        const picks = pair.map((b, i) => ({ move: choose(b, mix(seed, i + round * 7 + m.slot * 131 + m.round * 4099)), salt: `salt-${seed}-${m.round}-${m.slot}-${round}-${i}`.padEnd(16, "x") }));
        for (const seat of [0, 1] as const) {
          clock += 1;
          s = rps.apply(s, { t: 'commit', seat, round, commit: digest(rps.commitText(matchId, round, seat, picks[seat]!.move, picks[seat]!.salt)), at: clock }, digest).state;
        }
        for (const seat of [0, 1] as const) {
          clock += 1;
          const r = rps.apply(s, { t: 'reveal', seat, round, move: picks[seat]!.move, salt: picks[seat]!.salt, at: clock }, digest);
          if (r.verdict !== 'ok') throw new Error(`a bot's reveal was refused (${r.verdict})`);
          s = r.state;
        }
        const [a, b] = [picks[0]!.move, picks[1]!.move];
        moves[a] += 1;
        moves[b] += 1;
        learn(pair[0], a, b);
        learn(pair[1], b, a);
      }
      lengths.push(s.rounds.length);
      pair.forEach((b) => (byKind[b.kind].played += 1));
      if (s.winner !== null) byKind[pair[s.winner].kind].won += 1;
      ({ bracket, out } = rps.advance(bracket, out, { round: m.round, slot: m.slot, winner: s.winner === null ? null : seats[s.winner], at: new Date(clock) }));
    }
  }
  const champ = rps.champion(bracket);
  return {
    players: n,
    matches: lengths.length,
    moves,
    rounds: { mean: lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length), max: Math.max(0, ...lengths) },
    byKind,
    champion: champ ? (bots[Number(champ.slice(3))] as Bot).kind : 'random',
  };
}
