// The RPS match check (docs/RPS.md §3): seeded command streams (commits, reveals, forfeits, ticks, late
// and stale and forged sends) run through the real match machine (@quad/core `rps.apply`) and through an
// independent oracle written from the rules in docs/RPS.md, with its own data model (one mutable record,
// no shared helpers). Both must give the same verdict for every command and the same final match. The
// engine's stored log must replay to the same match too, through `rps.replay` and through the oracle.
// A failure is shrunk and printed with its seed. The pattern is quant-systems-lab's differential oracle
// and shrinker (its ADRs 0002 and 0004), as in the market book check (market-book.test.ts).
//
// RPS_RUNS seeds (default 10000) from RPS_SEED (default 1).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rps } from '@quad/core';
import { rng, shrink as shrinkWith } from '../__tests__/oracle.js';

type Cmd = rps.MatchCmd;
type Move = rps.Move;
type Seat = rps.Seat;
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const MATCH = 'm1';

interface Case {
  readonly config: rps.MatchConfig;
  readonly cmds: readonly Cmd[];
}

/** What both sides must agree on. */
interface Final {
  readonly verdicts: string[];
  readonly phase: string;
  readonly deadline: number | null;
  readonly wins: readonly number[];
  readonly strikes: readonly number[];
  readonly rounds: string[];
  readonly winner: number | null;
  readonly reason: string | null;
  readonly endedAt: number | null;
}

const roundLine = (r: { moves: readonly (Move | null)[]; winner: number | null; by: string; at: number }): string => `${r.moves.join('/')} ${r.winner ?? '-'} ${r.by} @${r.at}`;

function finalOf(s: rps.MatchState, verdicts: string[]): Final {
  return { verdicts, phase: s.phase, deadline: s.deadline, wins: [...s.wins], strikes: [...s.strikes], rounds: s.rounds.map(roundLine), winner: s.winner, reason: s.reason, endedAt: s.endedAt };
}

/** The system under test, and the log it would store. */
function runEngine(c: Case, digest: rps.Digest = sha): { final: Final; log: Cmd[]; state: rps.MatchState } {
  let s = rps.startMatch(MATCH, c.config, 0);
  const log: Cmd[] = [];
  const verdicts = c.cmds.map((cmd) => {
    const r = rps.apply(s, cmd, digest);
    s = r.state;
    if (r.log) log.push(r.log);
    return r.verdict;
  });
  return { final: finalOf(s, verdicts), log, state: s };
}

// ---- The oracle: the rules of docs/RPS.md §3, written again without @quad/core ----------------------

interface O {
  phase: 'commit' | 'reveal' | 'done';
  deadline: number;
  now: number;
  commit: [string | null, string | null];
  move: [Move | null, Move | null];
  wins: [number, number];
  strikes: [number, number];
  rounds: Array<{ moves: (Move | null)[]; winner: number | null; by: string; at: number }>;
  winner: number | null;
  reason: string | null;
  endedAt: number | null;
}

const BEATS: Record<Move, Move> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

function oracleStart(config: rps.MatchConfig): O {
  return { phase: 'commit', deadline: config.commitMs, now: 0, commit: [null, null], move: [null, null], wins: [0, 0], strikes: [0, 0], rounds: [], winner: null, reason: null, endedAt: null };
}

function oracleEnd(o: O, winner: number | null, reason: string, at: number): void {
  o.phase = 'done';
  o.winner = winner;
  o.reason = reason;
  o.endedAt = at;
}

function oracleRound(o: O, config: rps.MatchConfig, moves: (Move | null)[], winner: number | null, by: string, at: number): void {
  o.rounds.push({ moves, winner, by, at });
  if (winner === 0 || winner === 1) o.wins[winner] += 1;
  if (by === 'timeout') o.strikes[winner === 0 ? 1 : 0] += 1;
  if (by === 'void') {
    o.strikes[0] += 1;
    o.strikes[1] += 1;
  }
  o.commit = [null, null];
  o.move = [null, null];
  const need = (config.bestOf + 1) / 2;
  if (o.wins[0] === need) return oracleEnd(o, 0, 'won', at);
  if (o.wins[1] === need) return oracleEnd(o, 1, 'won', at);
  const outs = [0, 1].filter((s) => o.strikes[s]! >= config.strikeLimit);
  if (outs.length === 2) return oracleEnd(o, null, 'strikes', at);
  if (outs.length === 1) return oracleEnd(o, outs[0] === 0 ? 1 : 0, 'strikes', at);
  if (o.rounds.length === config.maxRounds) {
    let lead = 0;
    if (o.wins[1] > o.wins[0]) lead = 1;
    else if (o.wins[1] === o.wins[0] && o.strikes[1] < o.strikes[0]) lead = 1;
    return oracleEnd(o, lead, 'cap', at);
  }
  o.phase = 'commit';
  o.deadline = at + config.commitMs;
}

function runOracle(c: Case): Final {
  const o = oracleStart(c.config);
  const verdicts: string[] = [];
  for (const cmd of c.cmds) {
    const at = cmd.at > o.now ? cmd.at : o.now;
    o.now = at;
    let moved = false;
    while (o.phase !== 'done' && o.deadline <= at) {
      moved = true;
      const have = o.phase === 'commit' ? [o.commit[0] !== null, o.commit[1] !== null] : [o.move[0] !== null, o.move[1] !== null];
      const when = o.deadline;
      if (!have[0] && !have[1]) oracleRound(o, c.config, [o.move[0], o.move[1]], null, 'void', when);
      else oracleRound(o, c.config, [o.move[0], o.move[1]], have[0] ? 0 : 1, 'timeout', when);
    }
    if (cmd.t === 'tick') {
      verdicts.push(moved ? 'ok' : 'idle');
      continue;
    }
    if (o.phase === 'done') {
      verdicts.push('done');
      continue;
    }
    if (cmd.t === 'forfeit') {
      oracleEnd(o, cmd.seat === 0 ? 1 : 0, 'forfeit', at);
      verdicts.push('ok');
      continue;
    }
    const round = o.rounds.length + 1;
    if (cmd.round !== round) verdicts.push('stale');
    else if (cmd.t === 'commit') {
      if (o.phase !== 'commit') verdicts.push('phase');
      else if (o.commit[cmd.seat] !== null) verdicts.push('already');
      else if (!/^[0-9a-f]{64}$/.test(cmd.commit)) verdicts.push('bad_commit');
      else {
        o.commit[cmd.seat] = cmd.commit;
        if (o.commit[0] !== null && o.commit[1] !== null) {
          o.phase = 'reveal';
          o.deadline = at + c.config.revealMs;
        }
        verdicts.push('ok');
      }
    } else if (o.phase !== 'reveal') verdicts.push('phase');
    else if (o.move[cmd.seat] !== null) verdicts.push('already');
    else if (!/^[A-Za-z0-9_-]{16,128}$/.test(cmd.salt) || sha(`rps:${MATCH}:${round}:${cmd.seat}:${cmd.move}:${cmd.salt}`) !== o.commit[cmd.seat]) verdicts.push('bad_reveal');
    else {
      o.move[cmd.seat] = cmd.move;
      const [a, b] = o.move;
      if (a !== null && b !== null) {
        if (a === b) oracleRound(o, c.config, [a, b], null, 'draw', at);
        else oracleRound(o, c.config, [a, b], BEATS[a] === b ? 0 : 1, 'play', at);
      }
      verdicts.push('ok');
    }
  }
  return { verdicts, phase: o.phase, deadline: o.phase === 'done' ? null : o.deadline, wins: o.wins, strikes: o.strikes, rounds: o.rounds.map(roundLine), winner: o.winner, reason: o.reason, endedAt: o.endedAt };
}

// ---- The generator ----------------------------------------------------------------------------------

/**
 * Two simulated clients and a clock. They mostly play properly (commit, then reveal what they committed),
 * and now and then: arrive late, skip a send, send twice, send for the wrong round, reveal a move other
 * than the one committed, send garbage, copy the other seat's commitment and reveal, forfeit, or the
 * clock steps backwards. The clients track the match with the oracle, so they never read the engine.
 */
function generate(seed: number): Case {
  const r = rng(seed);
  const int = (k: number): number => Math.floor(r() * k);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
  const bestOf = pick([1, 3, 3, 5]);
  const config: rps.MatchConfig = { bestOf, commitMs: pick([3_000, 5_000, 20_000]), revealMs: pick([2_000, 4_000, 10_000]), maxRounds: bestOf + int(5), strikeLimit: 1 + int(3) };
  const cmds: Cmd[] = [];
  let now = 0;
  const secret: Array<{ move: Move; salt: string; commit: string; round: number } | null> = [null, null];
  const steps = 4 + int(70);
  for (let i = 0; i < steps; i += 1) {
    const o = runOracle({ config, cmds });
    if (o.phase === 'done' && r() < 0.7) break;
    const round = o.rounds.length + 1;
    const seat = int(2) as Seat;
    const k = r();
    now += k < 0.08 ? config.commitMs + int(config.commitMs) : r() < 0.15 ? 0 : 1 + int(1_500);
    const at = r() < 0.03 ? Math.max(0, now - 1_000 - int(3_000)) : now;
    const wrongRound = r() < 0.05 ? round + (r() < 0.5 ? -1 : 1) : round;
    if (k < 0.03) cmds.push({ t: 'forfeit', seat, at });
    else if (k < 0.1) cmds.push({ t: 'tick', at });
    else if (o.phase === 'commit' || r() < 0.08) {
      const move = pick(rps.MOVES);
      const salt = `s${seed}x${i}`.padEnd(16, 'z');
      const commit = r() < 0.04 ? 'not-a-hash' : sha(rps.commitText(MATCH, wrongRound, seat, move, salt));
      const theirs = secret[seat === 0 ? 1 : 0];
      // Copy the other seat's commitment: it can never be revealed from this seat.
      const copied = theirs && theirs.round === round && r() < 0.1 ? theirs.commit : commit;
      if (secret[seat]?.round !== round || r() < 0.1) secret[seat] = { move, salt, commit: copied, round: wrongRound };
      cmds.push({ t: 'commit', seat, round: wrongRound, commit: copied, at });
    } else {
      const mine = secret[seat];
      const theirs = secret[seat === 0 ? 1 : 0];
      const k2 = r();
      if (k2 < 0.06 && theirs) cmds.push({ t: 'reveal', seat, round, move: theirs.move, salt: theirs.salt, at });
      else if (k2 < 0.12 || !mine) cmds.push({ t: 'reveal', seat, round, move: pick(rps.MOVES), salt: k2 < 0.09 ? 'short' : 'x'.repeat(20), at });
      else cmds.push({ t: 'reveal', seat, round: mine.round, move: mine.move, salt: mine.salt, at });
    }
  }
  return { config, cmds };
}

// ---- The check --------------------------------------------------------------------------------------

/** Null when engine, oracle and both replays of the stored log agree; else what is wrong. */
function check(c: Case, digest?: rps.Digest): string | null {
  const engine = runEngine(c, digest);
  const oracle = runOracle(c);
  for (let i = 0; i < c.cmds.length; i += 1) {
    if (engine.final.verdicts[i] !== oracle.verdicts[i]) return `verdict #${i}: engine "${engine.final.verdicts[i]}" oracle "${oracle.verdicts[i]}"`;
  }
  const same = (a: Final, b: Final): string | null => {
    for (const key of ['phase', 'deadline', 'wins', 'strikes', 'rounds', 'winner', 'reason', 'endedAt'] as const) {
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return `${key}: ${JSON.stringify(a[key])} against ${JSON.stringify(b[key])}`;
    }
    return null;
  };
  const live = same(engine.final, oracle);
  if (live) return `engine and oracle differ, ${live}`;
  // The stored log, serialized as the database keeps it, replays to the same match.
  const stored = JSON.parse(JSON.stringify(engine.log)) as Cmd[];
  const replayed = finalOf(rps.replay(MATCH, c.config, 0, stored, digest ?? sha), []);
  const fromLog = same(replayed, engine.final);
  if (fromLog) return `the stored log replays differently, ${fromLog}`;
  const oracleLog = same(runOracle({ config: c.config, cmds: stored }), engine.final);
  if (oracleLog) return `the oracle reads the stored log differently, ${oracleLog}`;
  return null;
}

const shrink = (c: Case, fails: (x: Case) => boolean): Case => ({
  config: c.config,
  cmds: shrinkWith(c.cmds, (cmds) => fails({ config: c.config, cmds }), [{ at: 0 }]),
});

function describeFailure(seed: number, c: Case, minimal: Case, why: string): string {
  return [
    `rps match check failed: ${why}`,
    `seed ${seed} (reproduce: RPS_SEED=${seed} RPS_RUNS=1), config ${JSON.stringify(c.config)}`,
    `original length ${c.cmds.length}, minimal length ${minimal.cmds.length}:`,
    ...minimal.cmds.map((cmd) => `  ${JSON.stringify(cmd)}`),
  ].join('\n');
}

const RUNS = Number(process.env['RPS_RUNS'] ?? 10_000);
const FROM = Number(process.env['RPS_SEED'] ?? 1);

describe('rps match check', () => {
  it('plays every generated match exactly as the oracle does, and its stored log replays to the same match', () => {
    for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
      const c = generate(seed);
      const why = check(c);
      if (why === null) continue;
      const minimal = shrink(c, (x) => check(x) !== null);
      expect.fail(describeFailure(seed, c, minimal, check(minimal) ?? why));
    }
  }, 300_000);

  it('exercises what it claims to: every verdict, every way a round and a match end', () => {
    const verdicts = new Set<string>();
    const ends = new Set<string>();
    const rounds = new Set<string>();
    for (let seed = 1; seed <= 2_000; seed += 1) {
      const c = generate(seed);
      const { final } = runEngine(c);
      final.verdicts.forEach((v, i) => verdicts.add(`${c.cmds[i]?.t} ${v}`));
      if (final.reason) ends.add(`${final.reason} ${final.winner === null ? 'nobody' : 'one'}`);
      for (const line of final.rounds) rounds.add(line.split(' ')[2] as string);
    }
    for (const want of ['commit ok', 'commit stale', 'commit already', 'commit phase', 'commit bad_commit', 'commit done', 'reveal ok', 'reveal bad_reveal', 'reveal already', 'reveal phase', 'reveal stale', 'forfeit ok', 'tick ok', 'tick idle']) {
      expect(verdicts, want).toContain(want);
    }
    for (const want of ['won one', 'forfeit one', 'strikes one', 'strikes nobody', 'cap one']) expect(ends, want).toContain(want);
    for (const want of ['play', 'draw', 'timeout', 'void']) expect(rounds, want).toContain(want);
  });

  it('shrinks a planted commit-reveal bug to a minimal reproduction and names its seed', () => {
    // The planted bug: the commitment does not bind the seat, so one seat can reveal the other's.
    const unbound: rps.Digest = (text) => sha(text.replace(/^(rps:[^:]+:\d+):[01]:/, '$1:0:'));
    const seed = Array.from({ length: 2_000 }, (_, i) => i + 1).find((s) => check(generate(s), unbound) !== null);
    expect(seed).toBeDefined();
    const original = generate(seed as number);
    const minimal = shrink(original, (x) => check(x, unbound) !== null);
    expect(check(minimal, unbound)).not.toBeNull();
    expect(check(minimal)).toBeNull();
    // A handful of commands ending in the reveal the two sides judge differently.
    expect(minimal.cmds.length).toBeLessThan(original.cmds.length);
    expect(minimal.cmds.length).toBeLessThanOrEqual(6);
    expect(minimal.cmds.at(-1)?.t).toBe('reveal');
    expect(describeFailure(seed as number, original, minimal, 'x')).toContain(`RPS_SEED=${seed}`);
  });
});

describe('commit-reveal', () => {
  const config = rps.DEFAULT_MATCH;
  const salt = 'a-random-salt-1234';
  const commit = (seat: Seat, move: Move, round = 1): string => sha(rps.commitText(MATCH, round, seat, move, salt));

  it('holds nothing that names a move until both players have committed', () => {
    let s = rps.startMatch(MATCH, config, 0);
    s = rps.apply(s, { t: 'commit', seat: 0, round: 1, commit: commit(0, 'rock'), at: 1 }, sha).state;
    // Seat 0 has committed: the state holds a hash and nothing else, and nobody's view shows a move.
    expect(JSON.stringify(s)).not.toMatch(/rock|paper|scissors/);
    expect(JSON.stringify(rps.view(s, 1))).not.toMatch(/rock|paper|scissors/);
    // Revealing before the other side has committed is refused.
    expect(rps.apply(s, { t: 'reveal', seat: 0, round: 1, move: 'rock', salt, at: 2 }, sha).verdict).toBe('phase');
  });

  it('shows the other side a move only once the round is closed', () => {
    let s = rps.startMatch(MATCH, config, 0);
    s = rps.apply(s, { t: 'commit', seat: 0, round: 1, commit: commit(0, 'rock'), at: 1 }, sha).state;
    s = rps.apply(s, { t: 'commit', seat: 1, round: 1, commit: commit(1, 'paper'), at: 2 }, sha).state;
    s = rps.apply(s, { t: 'reveal', seat: 0, round: 1, move: 'rock', salt, at: 3 }, sha).state;
    expect(rps.view(s, 0).yourMove).toBe('rock');
    expect(JSON.stringify(rps.view(s, 1))).not.toMatch(/rock/);
    expect(JSON.stringify(rps.view(s, null))).not.toMatch(/rock/);
    s = rps.apply(s, { t: 'reveal', seat: 1, round: 1, move: 'paper', salt, at: 4 }, sha).state;
    expect(rps.view(s, null).rounds).toEqual([{ moves: ['rock', 'paper'], winner: 1, by: 'play', at: 4 }]);
  });

  it('refuses a reveal that does not match the commitment, and one copied from the other seat', () => {
    let s = rps.startMatch(MATCH, config, 0);
    s = rps.apply(s, { t: 'commit', seat: 0, round: 1, commit: commit(0, 'rock'), at: 1 }, sha).state;
    // Seat 1 copies seat 0's commitment, then tries to reveal seat 0's move and salt.
    s = rps.apply(s, { t: 'commit', seat: 1, round: 1, commit: commit(0, 'rock'), at: 2 }, sha).state;
    expect(rps.apply(s, { t: 'reveal', seat: 0, round: 1, move: 'paper', salt, at: 3 }, sha).verdict).toBe('bad_reveal');
    expect(rps.apply(s, { t: 'reveal', seat: 1, round: 1, move: 'rock', salt, at: 3 }, sha).verdict).toBe('bad_reveal');
    expect(rps.apply(s, { t: 'reveal', seat: 0, round: 1, move: 'rock', salt, at: 3 }, sha).verdict).toBe('ok');
  });

  it('gives the round to the player who met the deadline, and the match to the one who never misses', () => {
    let s = rps.startMatch(MATCH, { ...config, strikeLimit: 2 }, 0);
    s = rps.apply(s, { t: 'commit', seat: 0, round: 1, commit: commit(0, 'rock'), at: 1 }, sha).state;
    s = rps.asOf(s, config.commitMs, sha);
    expect(s.rounds).toEqual([{ moves: [null, null], winner: 0, by: 'timeout', at: config.commitMs }]);
    expect(s.strikes).toEqual([0, 1]);
    s = rps.apply(s, { t: 'commit', seat: 0, round: 2, commit: commit(0, 'rock', 2), at: config.commitMs + 1 }, sha).state;
    s = rps.asOf(s, 2 * config.commitMs, sha);
    expect(s).toMatchObject({ phase: 'done', winner: 0, reason: 'won' });
  });
});
