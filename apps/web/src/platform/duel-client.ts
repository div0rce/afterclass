// apps/web — a page's side of a head-to-head match (docs/DUELS.md §5). Any duel game uses it.
//
// The page folds the same command log through the same rules as the server (`@quad/core`), so a tap
// shows the moment it lands: the page applies it, sends it, and the server's answer either confirms
// what is already on screen or the match is folded again from the log. The server alone decides.
//
// With no address (`url: null`) the match is practice: the computer in the other seat, played here,
// counted nowhere.
import { duel } from '@quad/core';

type Rules<S, C extends duel.Timed, L> = duel.Rules<S, C, L>;

/** A match as this page sees it: what the server has filed, plus this player's commands still on their way. */
export class Timeline<S, C extends duel.Timed, L> {
  state: S;
  private readonly log: C[];
  private pending: Array<{ readonly n: number; readonly cmd: C }> = [];

  constructor(
    private readonly rules: Rules<S, C, L>,
    private readonly seed: number,
    private readonly loadouts: readonly [L, L],
    log: readonly C[],
    at: number,
  ) {
    this.log = [...log];
    this.state = duel.replay(rules, seed, loadouts, this.log, at);
  }

  /** This player's command, shown at once. False: the rules refuse it as the match stands here, and nothing is sent. */
  local(n: number, cmd: C): boolean {
    if (!this.rules.apply(this.state, cmd)) return false;
    this.pending.push({ n, cmd });
    return true;
  }

  /** The server's answer to command `n`: filed as `filed`, or refused. */
  ack(n: number, filed: C | null, at: number): void {
    const i = this.pending.findIndex((p) => p.n === n);
    const mine = i >= 0 ? this.pending.splice(i, 1)[0] : undefined;
    if (filed) this.log.splice(duel.slot(this.log, filed.at), 0, filed);
    // Filed exactly as shown: the match on screen already has it.
    if (mine && filed && JSON.stringify(mine.cmd) === JSON.stringify(filed)) return;
    this.rebuild(at);
  }

  /** The other seat's command, as the server filed it. It happened a moment ago, so the match is folded again. */
  remote(cmd: C, at: number): void {
    this.log.splice(duel.slot(this.log, cmd.at), 0, cmd);
    this.rebuild(at);
  }

  advance(at: number): void {
    this.rules.advance(this.state, at);
  }

  /** Commands sent and not yet answered. */
  waiting(): number {
    return this.pending.length;
  }

  private rebuild(at: number): void {
    const all = [...this.log];
    for (const p of this.pending) all.splice(duel.slot(all, p.cmd.at), 0, p.cmd);
    this.state = duel.replay(this.rules, this.seed, this.loadouts, all, at);
  }
}

/**
 * The server's clock, estimated from pings. The answer that came back quickest was held up least,
 * so it is the one believed; an estimate only moves when a quicker answer arrives or the old one ages.
 */
export class ServerClock {
  private offset = 0;
  private best = Infinity;
  private bestAt = -Infinity;

  /** A ping sent at `sent` and answered at `back` (both this page's clock) with the server's time `server`. */
  sample(sent: number, back: number, server: number): void {
    const trip = back - sent;
    if (trip < 0) return;
    if (trip <= this.best || back - this.bestAt > 20_000) {
      this.best = trip;
      this.bestAt = back;
      this.offset = server - (sent + back) / 2;
    }
  }

  /** What a message sent just now says the server's time is. It stands in until a ping has been answered. */
  hint(server: number, local: number): void {
    if (!this.synced) this.offset = server - local;
  }

  /** The server's time at this page's `local`. */
  at(local: number): number {
    return local + this.offset;
  }

  get synced(): boolean {
    return this.best !== Infinity;
  }
}

export type DuelPhase =
  /** Opening the connection, or getting it back. */
  | 'connecting'
  | 'idle'
  | 'queued'
  | 'playing'
  | 'over'
  /** Not open here, or nobody is signed in. */
  | 'closed'
  /** This player opened the game somewhere else, and that page has the seat. */
  | 'taken';

export interface DuelMatch<L> {
  readonly id: string;
  readonly seat: duel.Seat;
  readonly seed: number;
  readonly loadouts: readonly [L, L];
  readonly sides: readonly [duel.DuelSide, duel.DuelSide];
  /** The set as it stood before this match. */
  readonly wins: duel.SetWins;
  /** When play starts, on the server's clock. */
  readonly startsAt: number;
  /** True for a practice match played on this page. */
  readonly practice: boolean;
}

/** What a page needs of a socket: the browser's own, or a stand-in under test. */
export interface Wire {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
}

export interface DuelOptions<L> {
  /** The game's socket address, or null to play practice matches on this page. */
  readonly url: string | null;
  /** Called whenever something a screen shows has changed (not every frame). */
  readonly onChange: () => void;
  readonly open?: (url: string) => Wire;
  /** This page's clock, in milliseconds. */
  readonly now?: () => number;
  readonly timers?: { readonly set: (fn: () => void, ms: number) => unknown; readonly clear: (id: unknown) => void };
  /** The player's side of a practice match, as it should be shown. */
  readonly practiceSide?: () => duel.DuelSide;
  /** How strong the computer plays the next practice match, 0 to 1. */
  readonly practiceSkill?: () => number;
  readonly defaultLoadout?: L;
}

const PING_MS = duel.PING_MS;
const FIRST_PINGS = 4;
const RETRY_MS = [400, 900, 1_800, 3_500] as const;
/** A practice match steps the computer this often, as the server does. */
const STEP_MS = 100;

export class Duel<S, C extends duel.Timed, L> {
  phase: DuelPhase = 'connecting';
  /** While waiting: when the wait began and when the computer steps in, on the server's clock. */
  queued: { readonly since: number; readonly computerAt: number } | null = null;
  match: DuelMatch<L> | null = null;
  result: duel.DuelResult | null = null;
  /** True while a match is on and the connection is being got back. */
  away = false;
  /** True after asking for a match when the server had no room for one more. */
  full = false;
  /** True when a match ended while this page was away from it. */
  missed = false;
  /** After a result, going again with the same player: open, asked for by this player or by the other, or not on offer. */
  rematch: 'open' | 'asked' | 'wanted' | 'gone' = 'gone';
  /**
   * What became of that match, once the server has said: the seat this player had in it, its result, and
   * (`away`) whether it was their own ten seconds away that gave it up.
   */
  gone: ({ readonly seat: duel.Seat; readonly away: boolean } & Pick<duel.DuelResult, 'outcome' | 'rating'>) | null = null;

  private timeline: Timeline<S, C, L> | null = null;
  private readonly clock = new ServerClock();
  private wire: Wire | null = null;
  private want: { readonly loadout: L | undefined; readonly computer: boolean; readonly casual: boolean } | null = null;
  private n = 0;
  private lastAt = 0;
  private pings = new Map<number, number>();
  private pingId = 0;
  private pingTimer: unknown = null;
  /** This page's clock when it last said something the server is known to have heard: an answered ping, or the socket opening. */
  private provenAt: number | null = null;
  private retryTimer: unknown = null;
  private retries = 0;
  private botAt = 0;
  private skill = 0;
  private closed = false;
  private readonly local: () => number;
  private readonly timers: NonNullable<DuelOptions<L>['timers']>;

  constructor(
    private readonly rules: Rules<S, C, L>,
    private readonly opts: DuelOptions<L>,
  ) {
    this.local = opts.now ?? (() => Date.now());
    this.timers = opts.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };
    if (opts.url === null) this.phase = 'idle';
    else this.connect();
  }

  /** The server's clock now. */
  now(): number {
    return this.clock.at(this.local());
  }

  /** Match time now: negative during the count-in. */
  at(): number {
    return this.match ? this.now() - this.match.startsAt : 0;
  }

  /**
   * While a match is on and the connection is being got back: how long the server still holds the seat, at
   * the least. The server counts from this page's last word, or from the moment the socket closed, so this
   * counts from the last thing the server is known to have heard and not from the moment the loss was
   * noticed: a page that slept through a call wakes with little or nothing left, which is the truth, and the
   * count never promises a second the seat does not have. Null while the connection is there.
   */
  awayLeft(): number | null {
    if (!this.away || this.provenAt === null) return null;
    return Math.max(0, duel.AWAY_MS - (this.local() - this.provenAt));
  }

  /** Ask for a match: against a student, or (`computer`) straight against the computer. */
  queue(loadout: L | undefined, computer: boolean, casual = false): void {
    this.result = null;
    this.full = false;
    this.missed = false;
    this.gone = null;
    if (this.opts.url === null) return this.practice(loadout);
    this.want = { loadout, computer, casual };
    this.say({ t: 'queue', ...(loadout !== undefined ? { loadout } : {}), computer, casual });
  }

  /** Go again with the same player, in the same set. It starts when both have asked. */
  again(): void {
    if (this.phase !== 'over' || (this.rematch !== 'open' && this.rematch !== 'wanted')) return;
    this.rematch = 'asked';
    this.say({ t: 'rematch' });
    this.opts.onChange();
  }

  /** Stop waiting. */
  leave(): void {
    this.want = null;
    this.queued = null;
    if (this.opts.url === null) return;
    this.say({ t: 'leave' });
  }

  /** Back to the lobby after a result. */
  done(): void {
    if (this.phase !== 'over') return;
    // Whoever was asked to go again is told there is nobody to go again with.
    if (this.rematch !== 'gone' && this.opts.url !== null) this.say({ t: 'leave' });
    this.rematch = 'gone';
    this.match = null;
    this.timeline = null;
    this.result = null;
    this.set('idle');
  }

  /** A command from this player, now. False: refused here, nothing sent. */
  act(raw: unknown): boolean {
    const m = this.match;
    const line = this.timeline;
    if (!m || !line || this.phase !== 'playing') return false;
    const now = Math.max(this.lastAt, Math.round(this.at()));
    // Nothing is played during the count-in. Giving up is not play: it is filed at the match's first moment,
    // and the server calls the result at once (docs/DUELS.md §5).
    const walk = now <= 0 ? this.rules.command(raw, m.seat, duel.WALK_OFF_AT) : null;
    if (now <= 0 && (!walk || JSON.stringify(walk) !== JSON.stringify(this.rules.forfeit(m.seat, duel.WALK_OFF_AT)))) return false;
    const at = walk ? duel.WALK_OFF_AT : now;
    const cmd = walk ?? this.rules.command(raw, m.seat, at);
    if (!cmd) return false;
    const n = (this.n += 1);
    if (!line.local(n, cmd)) return false;
    this.lastAt = at;
    if (!m.practice) this.say({ t: 'cmd', n, at, c: raw });
    return true;
  }

  /** The match as of now, for drawing. Null outside one. */
  frame(): S | null {
    const m = this.match;
    const line = this.timeline;
    if (!m || !line) return null;
    const at = this.at();
    if (m.practice) this.playComputer(line, at);
    line.advance(at);
    if (m.practice && this.phase === 'playing') {
      const outcome = this.rules.outcome(line.state);
      if (outcome) {
        this.result = { outcome, rating: null, wins: duel.NO_WINS, rematchUntil: null };
        this.set('over');
      }
    }
    return line.state;
  }

  close(): void {
    this.closed = true;
    this.timers.clear(this.pingTimer);
    this.timers.clear(this.retryTimer);
    const wire = this.wire;
    this.wire = null;
    if (wire) {
      wire.onclose = null;
      wire.onmessage = null;
      wire.close();
    }
  }

  /** Take the seat back from another page of this player's. */
  retake(): void {
    if (this.phase !== 'taken' || this.closed) return;
    this.set('connecting');
    this.connect();
  }

  // ---- Practice: the whole match on this page ------------------------------------------------------

  private practice(loadout: L | undefined): void {
    const mine = loadout ?? this.opts.defaultLoadout ?? this.rules.defaultLoadout;
    this.skill = Math.max(duel.MIN_SKILL, Math.min(duel.MAX_SKILL, this.opts.practiceSkill?.() ?? duel.FIRST_MATCH_SKILL));
    const rating = duel.ratingOf(this.skill);
    const me = this.opts.practiceSide?.() ?? { card: null, computer: false, rating: duel.START_RATING, tier: duel.tierOf(duel.START_RATING).id, casual: true };
    const random = Math.floor(Math.random() * (2 ** 31 - 16));
    const seed = this.rules.seed?.(random, 0, 0) ?? random;
    this.begin(
      {
        id: `practice-${this.local()}`,
        seat: 0,
        seed,
        loadouts: [mine, this.rules.computerLoadout(seed, 0)],
        sides: [me, { card: null, computer: true, rating, tier: duel.tierOf(rating).id, casual: true }],
        wins: duel.NO_WINS,
        startsAt: this.now() + duel.COUNT_IN_MS,
        practice: true,
      },
      [],
    );
  }

  private playComputer(line: Timeline<S, C, L>, at: number): void {
    while (this.botAt < at && !this.rules.outcome(line.state)) {
      const to = Math.min(at, this.botAt + STEP_MS);
      for (const cmd of this.rules.bot(line.state, 1, this.skill, this.botAt, to)) this.rules.apply(line.state, cmd);
      line.advance(to);
      this.botAt = to;
    }
  }

  // ---- The connection -------------------------------------------------------------------------------

  private connect(): void {
    const url = this.opts.url;
    if (url === null || this.closed) return;
    const asked = this.local();
    const wire = (this.opts.open ?? ((u) => new WebSocket(u) as unknown as Wire))(url);
    this.wire = wire;
    wire.onopen = () => {
      this.retries = 0;
      this.pingId = 0;
      // The server took the socket some time after it was asked for: it has had this page since then at least.
      this.provenAt = Math.max(this.provenAt ?? asked, asked);
      this.ping();
    };
    wire.onmessage = (event) => {
      if (this.wire === wire && typeof event.data === 'string') this.hear(event.data);
    };
    wire.onclose = () => this.lost(wire);
  }

  /** The connection is gone, by its own word or (`hangUp`) because it stopped answering: it is got back. */
  private lost(wire: Wire, hangUp = false): void {
    if (this.wire !== wire) return;
    this.wire = null;
    this.timers.clear(this.pingTimer);
    this.pings.clear();
    if (hangUp) {
      try {
        wire.close();
      } catch {
        // Already closing.
      }
    }
    if (this.closed || this.phase === 'closed' || this.phase === 'taken') return;
    // A match keeps running on screen while the connection is got back.
    if (this.phase === 'playing') this.away = true;
    else if (this.phase !== 'over') this.phase = 'connecting';
    this.opts.onChange();
    const wait = RETRY_MS[Math.min(this.retries, RETRY_MS.length - 1)] as number;
    this.retries += 1;
    this.retryTimer = this.timers.set(() => this.connect(), wait);
  }

  private say(message: duel.ClientMsg): void {
    try {
      this.wire?.send(JSON.stringify(message));
    } catch {
      // The connection is going; it is got back and the server sends the match as it stands.
    }
  }

  private ping(): void {
    const wire = this.wire;
    if (!wire) return;
    // A ping nobody answered for this long: the connection is gone without having said so, as it is when a
    // phone is put away or a signal is lost. It is got back like one that closed. A timer that fired late (a
    // tab in the background) is no such thing: its last ping was answered.
    for (const sent of this.pings.values()) {
      if (this.local() - sent >= duel.SILENT_MS) return this.lost(wire, true);
    }
    const c = (this.pingId += 1);
    this.pings.set(c, this.local());
    this.say({ t: 'ping', c });
    // A few quick ones first, so the clock is good before the first match.
    this.pingTimer = this.timers.set(() => this.ping(), c < FIRST_PINGS ? 150 : PING_MS);
  }

  private hear(text: string): void {
    let m: duel.ServerMsg<C, L>;
    try {
      m = JSON.parse(text) as duel.ServerMsg<C, L>;
    } catch {
      return;
    }
    switch (m.t) {
      case 'pong': {
        const sent = this.pings.get(m.c);
        this.pings.delete(m.c);
        if (sent === undefined) return;
        this.clock.sample(sent, this.local(), m.s);
        this.provenAt = Math.max(this.provenAt ?? sent, sent);
        return;
      }
      case 'idle': {
        this.queued = null;
        // Back after a gap with a match still on screen: it ended while this page was away.
        if (this.phase === 'playing') {
          this.match = null;
          this.timeline = null;
          this.missed = true;
        }
        this.away = false;
        // A connection got back after a result: the other player was told nobody is here.
        if (this.phase === 'over') {
          this.rematch = 'gone';
          return this.opts.onChange();
        }
        this.set('idle');
        // Still wanted a match when the connection dropped: ask again.
        if (this.want) this.say({ t: 'queue', ...(this.want.loadout !== undefined ? { loadout: this.want.loadout } : {}), computer: this.want.computer, casual: this.want.casual });
        return;
      }
      case 'queued':
        this.queued = { since: m.since, computerAt: m.computerAt };
        return this.set('queued');
      case 'match':
        this.want = null;
        this.queued = null;
        // A page that just came back has no answered ping yet, and a match cannot be played backwards: a phone
        // whose clock runs ahead must not play this one past its end.
        this.clock.hint(m.now, this.local());
        return this.begin({ id: m.id, seat: m.seat, seed: m.seed, loadouts: m.loadouts, sides: m.sides, wins: m.wins, startsAt: m.startsAt, practice: false }, m.log);
      case 'cmd':
        this.timeline?.remote(m.c, this.at());
        return;
      case 'ack':
        this.timeline?.ack(m.n, m.c, this.at());
        return;
      case 'over':
        if (!this.match) return;
        this.result = { outcome: m.outcome, rating: m.rating, wins: m.wins, rematchUntil: m.rematchUntil };
        this.rematch = m.rematchUntil === null ? 'gone' : 'open';
        this.away = false;
        return this.set('over');
      case 'rematch':
        if (this.phase !== 'over') return;
        this.rematch = m.is === 'gone' ? 'gone' : 'wanted';
        return this.opts.onChange();
      case 'missed':
        // A match that ended with this player's page gone: the server says what became of it, once, before
        // the `idle` that puts the lobby up, or a moment after it when the result was still being stored.
        this.gone = { seat: m.seat, away: m.away, outcome: m.outcome, rating: m.rating };
        this.missed = true;
        return this.opts.onChange();
      case 'error':
        if (m.code === 'closed') return this.set('closed');
        if (m.code !== 'busy') return;
        // Asked for a match and got this: the server is full. Otherwise another page of this player's took the seat.
        if (this.want && this.phase === 'idle') {
          this.want = null;
          this.full = true;
          return this.opts.onChange();
        }
        // A match that was on goes with the seat. It comes back from the server if the seat is taken back.
        this.match = null;
        this.timeline = null;
        this.result = null;
        this.away = false;
        return this.set('taken');
    }
  }

  private begin(match: DuelMatch<L>, log: readonly C[]): void {
    this.match = match;
    this.result = null;
    this.rematch = 'gone';
    this.away = false;
    this.missed = false;
    this.gone = null;
    this.n = 0;
    this.lastAt = 0;
    this.botAt = 0;
    this.timeline = new Timeline(this.rules, match.seed, match.loadouts, log, Math.max(0, this.now() - match.startsAt));
    this.set('playing');
  }

  private set(phase: DuelPhase): void {
    this.phase = phase;
    this.opts.onChange();
  }
}

/** The address of a game's socket on this site. */
export function duelUrl(game: string, location: { readonly protocol: string; readonly host: string }): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/duels/${game}/ws`;
}
