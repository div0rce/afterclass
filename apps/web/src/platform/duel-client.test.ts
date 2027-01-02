// A page's side of a head-to-head match: what it shows must end up as what the server filed, whatever
// order the answers arrive in, and the clock it stamps commands with must follow the server's.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { duel, squirrels as sq } from '@quad/core';
import { Duel, ServerClock, Timeline, duelUrl, type Wire } from './duel-client';

const DECKS = [sq.DEFAULT_DECK, sq.DEFAULT_DECK] as const;

/** A whole match between two computers: the log a server would hold. */
function played(seed: number): sq.Cmd[] {
  const state = sq.start(seed, DECKS);
  const log: sq.Cmd[] = [];
  for (let t = 0; !state.outcome; t += 100) {
    const cmds = ([0, 1] as const).flatMap((seat) => sq.bot(state, seat, 0.6, t, t + 100)).sort((a, b) => a.at - b.at);
    for (const c of cmds) if (sq.apply(state, c)) log.push(c);
    sq.advance(state, t + 100);
  }
  return log;
}

const sorted = (state: sq.State): sq.State => ({ ...state, squirrels: [...state.squirrels].sort((a, b) => a.id - b.id) });

describe('a match as a page sees it', () => {
  it('ends as the server filed it, with its own commands shown at once and the other seat’s arriving late', () => {
    const log = played(99);
    const end = (log.at(-1)?.at ?? 0) + 200;
    const line = new Timeline(sq.RULES, 99, DECKS, [], 0);
    // Seat 0 is this page. Its commands are shown when made and answered 120 ms later; seat 1's arrive 90 ms late.
    const due: Array<{ at: number; run: () => void }> = [];
    let n = 0;
    for (const cmd of log) {
      if (cmd.seat === 0) {
        const id = (n += 1);
        due.push({ at: cmd.at, run: () => expect(line.local(id, cmd)).toBe(true) });
        due.push({ at: cmd.at + 120, run: () => line.ack(id, cmd, cmd.at + 120) });
      } else {
        due.push({ at: cmd.at + 90, run: () => line.remote(cmd, cmd.at + 90) });
      }
    }
    due.sort((a, b) => a.at - b.at);
    for (const step of due) {
      line.advance(step.at);
      step.run();
    }
    line.advance(end);
    expect(line.waiting()).toBe(0);
    expect(sorted(line.state)).toEqual(sorted(duel.replay(sq.RULES, 99, DECKS, log, end)));
  });

  it('takes back a command the server refused, and moves one the server filed at another time', () => {
    const line = new Timeline(sq.RULES, 5, DECKS, [], 0);
    line.advance(sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS + 100);
    const q = line.state.squirrels.find((s) => s.field === 0) as sq.Squirrel;
    const at = line.state.at;
    expect(line.local(1, { t: 'tap', seat: 0, at, id: q.id })).toBe(true);
    expect(line.state.sides[0].acorns).toBe(sq.FIRST_ACORNS + 1);
    line.ack(1, null, at + 80);
    expect(line.state.sides[0].acorns).toBe(sq.FIRST_ACORNS);
    expect(line.state.squirrels.find((s) => s.id === q.id)?.out).toBeNull();

    expect(line.local(2, { t: 'tap', seat: 0, at: at + 100, id: q.id })).toBe(true);
    line.ack(2, { t: 'tap', seat: 0, at: at + 60, id: q.id }, at + 200);
    expect(line.state.squirrels.find((s) => s.id === q.id)).toMatchObject({ out: 'tapped', outAt: at + 60 });
    // A tap the rules refuse here is never sent.
    expect(line.local(3, { t: 'tap', seat: 0, at: at + 300, id: q.id })).toBe(false);
    expect(line.waiting()).toBe(0);
  });

  it('starts from the log a returning page is sent', () => {
    const log = played(7).slice(0, 40);
    const at = (log.at(-1)?.at ?? 0) + 10;
    expect(sorted(new Timeline(sq.RULES, 7, DECKS, log, at).state)).toEqual(sorted(duel.replay(sq.RULES, 7, DECKS, log, at)));
  });
});

describe('the server’s clock', () => {
  it('is read from the quickest answer', () => {
    const clock = new ServerClock();
    expect(clock.synced).toBe(false);
    expect(clock.at(500)).toBe(500);
    // What a message says of the server's time does until a ping is answered, and never after.
    clock.hint(10_480, 500);
    expect([clock.at(500), clock.synced]).toEqual([10_480, false]);
    // The server is 10 000 ahead. A slow answer (held up on the way back) reads it wrong by half the delay.
    clock.sample(1000, 1400, 11_100);
    expect(clock.at(2000)).toBe(11_900);
    clock.sample(2000, 2040, 12_020);
    expect(clock.at(3000)).toBe(13_000);
    // A slower one after it changes nothing.
    clock.sample(3000, 3600, 13_050);
    expect(clock.at(4000)).toBe(14_000);
    expect(clock.synced).toBe(true);
    // Until the quick one is old: then the latest is taken.
    clock.sample(30_000, 30_100, 40_050);
    expect(clock.at(31_000)).toBe(41_000);
    clock.hint(1, 31_000);
    expect(clock.at(31_000)).toBe(41_000);
  });
});

/** A socket the test holds both ends of. `wires` is every one opened, and `hung` the ones the page hung up on. */
function wired(): { open: (url: string) => Wire; sent: duel.ClientMsg[]; tell: (m: duel.ServerMsg<sq.Cmd, sq.Deck>) => void; drop: () => void; opened: string[]; wires: Wire[]; hung: Wire[] } {
  const sent: duel.ClientMsg[] = [];
  const opened: string[] = [];
  const wires: Wire[] = [];
  const hung: Wire[] = [];
  let wire: Wire | null = null;
  return {
    sent,
    opened,
    wires,
    hung,
    open: (url) => {
      opened.push(url);
      const w: Wire = { send: (data) => void sent.push(JSON.parse(data) as duel.ClientMsg), close: () => void hung.push(w), onopen: null, onmessage: null, onclose: null };
      wire = w;
      wires.push(w);
      queueMicrotask(() => w.onopen?.());
      return w;
    },
    tell: (m) => wire?.onmessage?.({ data: JSON.stringify(m) }),
    drop: () => wire?.onclose?.(),
  };
}

function timers(): { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void; run: () => void } {
  let waiting: Array<{ id: number; fn: () => void }> = [];
  let ids = 0;
  return {
    set: (fn) => {
      ids += 1;
      waiting.push({ id: ids, fn });
      return ids;
    },
    clear: (id) => {
      waiting = waiting.filter((w) => w.id !== id);
    },
    run: () => {
      const now = waiting;
      waiting = [];
      for (const w of now) w.fn();
    },
  };
}

describe('a page in a live match', () => {
  const side: duel.DuelSide = { card: null, computer: false, rating: 1000, tier: 'freshman', casual: false };
  const match = (startsAt: number, now: number, log: sq.Cmd[] = []): duel.ServerMsg<sq.Cmd, sq.Deck> => ({ t: 'match', id: 'm1', seat: 0, seed: 5, loadouts: DECKS, sides: [side, { ...side, computer: true }], wins: duel.NO_WINS, startsAt, now, log });

  function page(): { d: Duel<sq.State, sq.Cmd, sq.Deck>; net: ReturnType<typeof wired>; t: ReturnType<typeof timers>; clock: { now: number }; changes: { n: number } } {
    const net = wired();
    const t = timers();
    const clock = { now: 50_000 };
    const changes = { n: 0 };
    const d = new Duel(sq.RULES, { url: 'ws://x/api/v1/duels/squirrels/ws', onChange: () => void (changes.n += 1), open: net.open, now: () => clock.now, timers: t });
    return { d, net, t, clock, changes };
  }

  it('asks, waits, plays, and stamps a tap with the server’s match time', async () => {
    const { d, net, clock } = page();
    await Promise.resolve();
    expect(net.sent[0]).toEqual({ t: 'ping', c: 1 });
    // The server's clock is 1000 ahead of this page's.
    clock.now += 20;
    net.tell({ t: 'pong', c: 1, s: 51_010 });
    net.tell({ t: 'idle' });
    expect(d.phase).toBe('idle');
    d.queue(sq.DEFAULT_DECK, false);
    expect(net.sent.at(-1)).toEqual({ t: 'queue', loadout: sq.DEFAULT_DECK, computer: false, casual: false });
    net.tell({ t: 'queued', since: 51_020, computerAt: 57_020 });
    expect([d.phase, d.queued]).toEqual(['queued', { since: 51_020, computerAt: 57_020 }]);
    net.tell(match(d.now() + duel.COUNT_IN_MS, d.now()));
    expect(d.phase).toBe('playing');
    expect(d.act({ t: 'tap', id: 1 })).toBe(false); // the count-in: nothing is played yet
    clock.now += duel.COUNT_IN_MS + sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS + 40;
    const state = d.frame() as sq.State;
    const q = state.squirrels.find((s) => s.field === 0) as sq.Squirrel;
    expect(d.act({ t: 'tap', id: q.id })).toBe(true);
    const at = sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS + 40;
    expect(net.sent.at(-1)).toEqual({ t: 'cmd', n: 1, at, c: { t: 'tap', id: q.id } });
    expect((d.frame() as sq.State).sides[0].acorns).toBe(sq.FIRST_ACORNS + 1);
    // A second tap on it is refused here and never sent.
    const before = net.sent.length;
    expect(d.act({ t: 'tap', id: q.id })).toBe(false);
    expect(net.sent.length).toBe(before);
    net.tell({ t: 'ack', n: 1, c: { t: 'tap', seat: 0, at, id: q.id } });
    net.tell({ t: 'over', outcome: { winner: 0, reason: 'forfeit', at: 9000 }, rating: { before: 1000, after: 1008 }, wins: [1, 0], rematchUntil: null });
    expect([d.phase, d.result?.rating?.after]).toEqual(['over', 1008]);
    d.done();
    expect([d.phase, d.match]).toEqual(['idle', null]);
  });

  it('goes again with the same player when both ask, and says when there is nobody to go again with', async () => {
    const { d, net, clock } = page();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    const over: duel.ServerMsg<sq.Cmd, sq.Deck> = { t: 'over', outcome: { winner: 1, reason: 'empty', at: 9000 }, rating: null, wins: [0, 1], rematchUntil: clock.now + duel.REMATCH_MS };
    net.tell(match(d.now(), d.now()));
    d.again();
    expect(net.sent.some((m) => m.t === 'rematch')).toBe(false); // nothing to go again after yet
    net.tell(over);
    expect(d.rematch).toBe('open');
    net.tell({ t: 'rematch', is: 'asked' });
    expect(d.rematch).toBe('wanted');
    d.again();
    d.again();
    expect([d.rematch, net.sent.filter((m) => m.t === 'rematch').length]).toEqual(['asked', 1]);
    net.tell(match(d.now(), d.now()));
    expect([d.phase, d.rematch, d.result]).toEqual(['playing', 'gone', null]);
    net.tell(over);
    net.tell({ t: 'rematch', is: 'gone' });
    expect(d.rematch).toBe('gone');
    d.done();
    expect(net.sent.at(-1)?.t).not.toBe('leave');
    net.tell(match(d.now(), d.now()));
    net.tell(over);
    d.done(); // with the offer still open, the other player is told
    expect(net.sent.at(-1)).toEqual({ t: 'leave' });
  });

  it('gives a match up during the count-in, filed at its first moment, so the key that gives up never does nothing', async () => {
    const { d, net } = page();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    net.tell(match(d.now() + duel.COUNT_IN_MS, d.now()));
    expect(d.act({ t: 'forfeit' })).toBe(true);
    expect(net.sent.at(-1)).toEqual({ t: 'cmd', n: 1, at: duel.WALK_OFF_AT, c: { t: 'forfeit' } });
    // Shown on this page at once, and not asked for twice.
    expect(sq.RULES.outcome(d.frame() as sq.State)).toEqual({ winner: 1, reason: 'forfeit', at: duel.WALK_OFF_AT });
    const sent = net.sent.length;
    expect(d.act({ t: 'forfeit' })).toBe(false);
    expect(net.sent.length).toBe(sent);
    net.tell({ t: 'ack', n: 1, c: { t: 'forfeit', seat: 0, at: duel.WALK_OFF_AT } });
    net.tell({ t: 'over', outcome: { winner: 1, reason: 'forfeit', at: duel.WALK_OFF_AT }, rating: { before: 1000, after: 992 } });
    expect([d.phase, d.result?.outcome.reason, d.result?.rating?.after]).toEqual(['over', 'forfeit', 992]);
  });

  it('gets the connection back and carries on from what the server sends', async () => {
    const { d, net, t, clock } = page();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    d.queue(undefined, false, true);
    net.tell({ t: 'queued', since: 1, computerAt: 2 });
    net.drop();
    expect(d.phase).toBe('connecting');
    t.run();
    await Promise.resolve();
    expect(net.opened).toHaveLength(2);
    // Still wanted a match: it asks again.
    net.tell({ t: 'idle' });
    expect(net.sent.at(-1)).toEqual({ t: 'queue', computer: false, casual: true });
    net.tell(match(clock.now - 5000, clock.now));
    net.drop();
    expect([d.phase, d.away]).toEqual(['playing', true]);
    t.run();
    await Promise.resolve();
    net.tell(match(clock.now - 5000, clock.now, [{ t: 'play', seat: 1, at: 100, card: 'sprinter', pad: null }]));
    expect([d.phase, d.away]).toEqual(['playing', false]);
    // It ended while the page was away: back to the lobby, and it says so.
    net.drop();
    t.run();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    expect([d.phase, d.match, d.missed]).toEqual(['idle', null, true]);
  });

  it('counts the ten seconds its seat is held from the last thing the server is known to have heard, and only while the connection is being got back', async () => {
    const { d, net, t, clock } = page();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    expect(d.awayLeft()).toBeNull();
    net.tell(match(clock.now - 5000, clock.now));
    expect(d.awayLeft()).toBeNull();
    // No ping is answered yet: the socket itself, taken a second and a half ago, is what the server has had.
    clock.now += 1500;
    net.drop();
    expect([d.phase, d.away, d.awayLeft()]).toEqual(['playing', true, duel.AWAY_MS - 1500]);
    clock.now += 4000;
    expect(d.awayLeft()).toBe(duel.AWAY_MS - 5500);
    // A phone that slept through a call wakes with nothing left, and never with less than nothing.
    clock.now += 60_000;
    expect(d.awayLeft()).toBe(0);
    // Back in the match: there is nothing to count.
    t.run();
    await Promise.resolve();
    net.tell(match(clock.now - 70_500, clock.now));
    expect([d.phase, d.away, d.awayLeft()]).toEqual(['playing', false, null]);
    // An answered ping is proof from the moment it was sent.
    net.tell({ t: 'pong', c: 1, s: clock.now });
    clock.now += 150;
    t.run();
    const proven = clock.now;
    expect(net.sent.at(-1)).toEqual({ t: 'ping', c: 2 });
    clock.now += 30;
    net.tell({ t: 'pong', c: 2, s: clock.now });
    // What the server says after that is none: the other seat's commands can keep arriving on a line the
    // server no longer hears this page on, and the seat is then held from the page's last word, not the server's.
    clock.now += 1200;
    net.tell({ t: 'cmd', c: { t: 'send', seat: 1, at: 100, send: 'sprinter' } });
    clock.now += 300;
    net.drop();
    expect(d.awayLeft()).toBe(duel.AWAY_MS - (clock.now - proven));
    expect(clock.now - proven).toBe(1530);
  });

  it('takes a connection that stopped answering for a lost one and gets it back: a phone put away, a signal lost', async () => {
    const { d, net, t, clock } = page();
    await Promise.resolve();
    const proven = clock.now;
    net.tell({ t: 'pong', c: 1, s: clock.now });
    net.tell({ t: 'idle' });
    net.tell(match(clock.now - 5000, clock.now));
    // From here nothing comes back, and nothing hangs up. Pings go out on the beat.
    for (let beat = 0; beat < 3; beat += 1) {
      clock.now += duel.PING_MS;
      t.run();
    }
    // The oldest of them has waited four seconds: not yet.
    expect([d.away, net.hung.length, net.sent.at(-1)]).toEqual([false, 0, { t: 'ping', c: 4 }]);
    clock.now += duel.PING_MS;
    t.run();
    // Six: past `SILENT_MS`. The match stays up, the count runs from the last answered ping, and the dead line is hung up on.
    expect(duel.SILENT_MS).toBeLessThan(3 * duel.PING_MS);
    expect([d.phase, d.away, net.hung, d.awayLeft()]).toEqual(['playing', true, [net.wires[0]], duel.AWAY_MS - (clock.now - proven)]);
    expect(net.sent.at(-1)).toEqual({ t: 'ping', c: 4 });
    t.run();
    await Promise.resolve();
    expect(net.opened).toHaveLength(2);
    net.tell(match(clock.now - 13_000, clock.now));
    expect([d.phase, d.away, d.awayLeft()]).toEqual(['playing', false, null]);
    // Whatever the old line does now is nobody's: its own close, when the browser gets round to it, changes nothing.
    net.wires[0]?.onclose?.();
    net.wires[0]?.onmessage?.({ data: JSON.stringify({ t: 'idle' }) });
    expect([d.phase, d.away, net.opened.length]).toEqual(['playing', false, 2]);
  });

  it('does the same in the lobby, so a key pressed there is not pressed into nothing', async () => {
    const { d, net, t, clock } = page();
    await Promise.resolve();
    net.tell({ t: 'pong', c: 1, s: clock.now });
    net.tell({ t: 'idle' });
    for (let beat = 0; beat < 4; beat += 1) {
      clock.now += duel.PING_MS;
      t.run();
    }
    expect([d.phase, net.hung.length]).toEqual(['connecting', 1]);
    t.run();
    await Promise.resolve();
    net.tell({ t: 'idle' });
    expect([d.phase, net.opened.length]).toEqual(['idle', 2]);
  });

  it('does not take a timer that fired late for a lost connection: a tab in the background whose pings were all answered', async () => {
    const { d, net, t, clock } = page();
    await Promise.resolve();
    net.tell({ t: 'pong', c: 1, s: clock.now });
    net.tell({ t: 'idle' });
    net.tell(match(clock.now - 5000, clock.now));
    for (let late = 2; late <= 4; late += 1) {
      // A minute between two pings, and each one answered as soon as it is sent.
      clock.now += 60_000;
      t.run();
      expect(net.sent.at(-1)).toEqual({ t: 'ping', c: late });
      clock.now += 40;
      net.tell({ t: 'pong', c: late, s: clock.now });
    }
    expect([d.phase, d.away, net.hung.length, net.opened.length]).toEqual(['playing', false, 0, 1]);
  });

  it('is told what became of a match it was away for, and shows the lobby with that', async () => {
    const lost = { seat: 0, away: true, outcome: { winner: 1, reason: 'forfeit', at: 5000 }, rating: { before: 1000, after: 992 } } as const;
    // Back too late with the match still on the screen: the result first, then the lobby.
    const a = page();
    await Promise.resolve();
    a.net.tell({ t: 'idle' });
    a.net.tell(match(a.clock.now - 5000, a.clock.now));
    a.net.drop();
    a.t.run();
    await Promise.resolve();
    a.net.tell({ t: 'missed', ...lost });
    expect([a.d.phase, a.d.missed, a.d.gone]).toEqual(['playing', true, lost]);
    a.net.tell({ t: 'idle' });
    expect([a.d.phase, a.d.match, a.d.frame(), a.d.missed, a.d.gone, a.d.awayLeft()]).toEqual(['idle', null, null, true, lost, null]);

    // A page opened long after hears it the same way, with no match of its own to lose.
    const b = page();
    await Promise.resolve();
    b.net.tell({ t: 'missed', ...lost });
    b.net.tell({ t: 'idle' });
    expect([b.d.phase, b.d.missed, b.d.gone]).toEqual(['idle', true, lost]);

    // Or a moment after the lobby, when the result was still being stored: the page is told to draw again.
    const c = page();
    await Promise.resolve();
    c.net.tell({ t: 'idle' });
    expect([c.d.missed, c.d.gone]).toEqual([false, null]);
    const drawn = c.changes.n;
    c.net.tell({ t: 'missed', ...lost });
    expect([c.d.phase, c.d.missed, c.d.gone, c.changes.n]).toEqual(['idle', true, lost, drawn + 1]);

    // Asking for the next match puts the news away, and so does a match that begins.
    c.d.queue(undefined, true);
    expect([c.d.missed, c.d.gone]).toEqual([false, null]);
    b.net.tell(match(b.clock.now + duel.COUNT_IN_MS, b.clock.now));
    expect([b.d.phase, b.d.missed, b.d.gone]).toEqual(['playing', false, null]);
  });

  it('comes back into a match at the server’s time when the phone’s clock is wrong, before any ping is answered', async () => {
    for (const wrong of [3_600_000, 25_000, -25_000]) {
      const { d, net, clock } = page();
      await Promise.resolve();
      // Five seconds in, by the server. This phone's clock is `wrong` off.
      const server = clock.now - wrong;
      net.tell(match(server - 5000, server));
      expect(d.at()).toBe(5000);
      expect((d.frame() as sq.State).outcome).toBeNull();
      expect(sorted(d.frame() as sq.State)).toEqual(sorted(duel.replay(sq.RULES, 5, DECKS, [], 5000)));
      // The first answered ping is better still, and takes over.
      clock.now += 40;
      net.tell({ t: 'pong', c: 1, s: server + 30 });
      expect(d.at()).toBe(5050);
      expect(d.act({ t: 'forfeit' })).toBe(true);
    }
  });

  it('stops for a closed game and for a seat taken elsewhere, and says when the server is full', async () => {
    const a = page();
    await Promise.resolve();
    a.net.tell({ t: 'error', code: 'closed' });
    a.net.drop();
    a.t.run();
    expect([a.d.phase, a.net.opened.length]).toEqual(['closed', 1]);

    const b = page();
    await Promise.resolve();
    b.net.tell({ t: 'idle' });
    b.net.tell({ t: 'error', code: 'busy' });
    b.net.drop();
    b.t.run();
    expect([b.d.phase, b.net.opened.length]).toEqual(['taken', 1]);
    b.d.retake();
    expect(b.net.opened.length).toBe(2);

    // In the middle of a match: the match is the other page's now, and nothing of it stays on this one.
    const e = page();
    await Promise.resolve();
    e.net.tell({ t: 'idle' });
    e.net.tell(match(e.d.now() + duel.COUNT_IN_MS, e.d.now()));
    expect(e.d.phase).toBe('playing');
    e.net.tell({ t: 'error', code: 'busy' });
    expect([e.d.phase, e.d.match, e.d.frame()]).toEqual(['taken', null, null]);

    const c = page();
    await Promise.resolve();
    c.net.tell({ t: 'idle' });
    c.d.queue(undefined, true);
    c.net.tell({ t: 'error', code: 'busy' });
    expect([c.d.phase, c.d.full]).toEqual(['idle', true]);
  });
});

describe('a practice match', () => {
  it('is played on the page against the computer and counts nowhere', () => {
    const clock = { now: 1000 };
    const d = new Duel(sq.RULES, { url: null, onChange: () => undefined, now: () => clock.now, practiceSkill: () => 0.4 });
    expect(d.phase).toBe('idle');
    d.queue(['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel'], true);
    expect(d.match).toMatchObject({ seat: 0, practice: true, startsAt: 1000 + duel.COUNT_IN_MS, loadouts: [['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel'], sq.computerDeck(d.match?.seed ?? 0, 0)] });
    expect(d.match?.sides[1]).toEqual({ card: null, computer: true, rating: duel.ratingOf(0.4), tier: duel.tierOf(duel.ratingOf(0.4)).id, casual: true });
    // Nobody touches the screen: the computer plays, and the tray empties.
    for (let i = 0; i < 1300 && d.phase === 'playing'; i += 1) {
      clock.now += 100;
      d.frame();
    }
    expect(d.phase).toBe('over');
    expect(d.result).toMatchObject({ outcome: { winner: 1, reason: 'empty' }, rating: null });
    const state = d.frame() as sq.State;
    expect(state.sides[1].tapped).toBeGreaterThan(5);
  });
});

describe('a practice match given up', () => {
  it('ends during the count-in too, on the next frame, and counts nowhere', () => {
    const clock = { now: 1000 };
    const d = new Duel(sq.RULES, { url: null, onChange: () => undefined, now: () => clock.now, practiceSkill: () => 0.4 });
    d.queue(sq.DEFAULT_DECK, true);
    expect(d.act({ t: 'tap', id: 1 })).toBe(false);
    expect(d.act({ t: 'forfeit' })).toBe(true);
    d.frame();
    expect([d.phase, d.result]).toEqual(['over', { outcome: { winner: 1, reason: 'forfeit', at: duel.WALK_OFF_AT }, rating: null, wins: duel.NO_WINS, rematchUntil: null }]);
  });
});

describe('a game’s socket address', () => {
  it('is on this site, secure when the page is', () => {
    expect(duelUrl('squirrels', { protocol: 'https:', host: 'afterclass.lol' })).toBe('wss://afterclass.lol/api/v1/duels/squirrels/ws');
    expect(duelUrl('squirrels', { protocol: 'http:', host: 'afterclass.localhost:8188' })).toBe('ws://afterclass.localhost:8188/api/v1/duels/squirrels/ws');
  });
});

describe('the page of a head-to-head game', () => {
  it('links to nothing that sells, so a loss never leads to an offer (ADR-0047)', () => {
    const page = readFileSync(new URL('./squirrels.tsx', import.meta.url), 'utf8');
    expect(page).not.toMatch(/\/(?:shop|store|plus|market)\b|NextCard|SlotLine/);
  });
});
