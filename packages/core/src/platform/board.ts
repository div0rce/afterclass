// @quad/core — the money board (ADR-0040): everything the money machine knows on one staff page, as facts.
// A fact is one sentence with its number, where it was read, and what kind of number it is. The page draws
// facts, and "ask the machine why" may only answer by pointing at them. Pure: the caller brings the reads.
import { MONEY_OFFER, MONEY_SOURCES, type MoneyAudit, type MoneyLine, type MoneySource } from './money.js';
import type { ArmReading, JudgedId, Measure, StaffExperiment } from './judge.js';
import type { Leak, LeakId } from './leaks.js';
import type { ViewSurface } from './surfaces.js';

/**
 * `live`: counted from real records. `test`: money taken with Stripe in test mode, so nobody paid it.
 * `guess`: a forecast. `unmeasured`: nothing says, and the sentence says why not.
 */
export const FACT_STATES = ['live', 'test', 'guess', 'unmeasured'] as const;
export type FactState = (typeof FACT_STATES)[number];
export const BOARD_SECTIONS = ['money', 'why', 'features', 'offers', 'leaks', 'brain', 'tests', 'gaps'] as const;
export type BoardSection = (typeof BOARD_SECTIONS)[number];

export interface BoardFact {
  /** Stable, and what an answer cites. */
  readonly id: string;
  readonly section: BoardSection;
  readonly label: string;
  /** The number, written out. Null exactly when `state` is `unmeasured`. */
  readonly value: string | null;
  readonly says: string;
  readonly state: FactState;
  /** The table or read it came from. */
  readonly from: string;
}

/** GET /api/v1/staff/board. Totals only; nobody is named. */
export interface StaffBoardResponse {
  readonly at: string;
  readonly days: number;
  readonly campus: string | null;
  readonly facts: readonly BoardFact[];
  /** Whether this server has a model to ask. */
  readonly ask: boolean;
}

/** Features whose money is shown, by the pages that belong to each. */
export const BOARD_FEATURES: Readonly<Record<string, { readonly label: string; readonly surfaces: readonly ViewSurface[] }>> = {
  quad: { label: 'Quad', surfaces: ['canvas'] },
  daily: { label: 'The daily', surfaces: ['daily'] },
  feed: { label: 'The feed', surfaces: ['feed'] },
  room: { label: 'Rooms', surfaces: ['room', 'room.visit'] },
  drops: { label: 'Drops', surfaces: ['drop', 'drops', 'hunt'] },
  bracket: { label: 'The bracket', surfaces: ['bracket'] },
  rps: { label: 'Rock paper scissors', surfaces: ['rps', 'rps.tournament'] },
  valentine: { label: 'The Valentine’s matcher', surfaces: ['valentine'] },
  crews: { label: 'Crews', surfaces: ['guilds', 'guild'] },
  events: { label: 'Events', surfaces: ['events', 'event'] },
  market: { label: 'The market', surfaces: ['market'] },
  workshop: { label: 'The workshop', surfaces: ['workshop'] },
};
/** Under this many players, a feature's money could point at a person. */
export const BOARD_MIN_PLAYERS = 10;
/** Visits are kept 30 days, so a feature's money is read over 28 at most. */
export const BOARD_VISIT_DAYS = 28;

export interface BoardPlayers {
  /** Players who played anything in the window. */
  readonly players: number;
  readonly payers: number;
  /** US cents players paid, less what was taken back. */
  readonly cents: number;
}
export interface BoardFeatureRow extends BoardPlayers {
  readonly feature: string;
}
export interface BoardOfferRow {
  readonly action: string;
  /** Player-days it was shown on, and those it was followed on. */
  readonly shown: number;
  readonly followed: number;
}
export interface BoardOfferMoneyRow {
  readonly action: string;
  readonly payments: number;
  readonly cents: number;
}
/** What the brain picked over the last day, per move. Averages are over cards it did not pick at random. */
export interface BoardPickRow {
  readonly action: string;
  readonly cards: number;
  readonly random: number;
  readonly shown: number;
  readonly followed: number;
  readonly today: number | null;
  readonly later: number | null;
  /** What its next best move was expected to bring, today and later together. */
  readonly next: number | null;
}

export interface BoardInput {
  readonly days: number;
  /** Stripe is in test mode. */
  readonly test: boolean;
  readonly lines: readonly MoneyLine[];
  /** The same number of days before the window. */
  readonly before: readonly MoneyLine[];
  readonly audit: MoneyAudit;
  readonly players: BoardPlayers;
  readonly featureDays: number;
  readonly features: readonly BoardFeatureRow[];
  readonly offers: readonly BoardOfferRow[];
  readonly offerMoney: readonly BoardOfferMoneyRow[];
  readonly leaks: readonly Leak[];
  readonly brain: { readonly mode: 'watching' | 'live' | 'won' | 'lost'; readonly picks: readonly BoardPickRow[] };
  /** Null: the reader sees one campus, and a test runs over all of them. */
  readonly tests: readonly StaffExperiment[] | null;
}

const SOURCE: Readonly<Record<MoneySource, string>> = { plus: 'Afterclass+', store: 'The store', shop_invoice: 'Shop invoices', shop_plan: 'Shop plans' };
const LEAK: Readonly<Record<LeakId, string>> = {
  plus_failing: 'Members whose card is failing', plus_leaving: 'Members who cancelled and are still in', plus_quiet: 'Members gone quiet', plus_unpaid: 'Afterclass+ checkouts left open',
  plus_ended: 'Members who left', store_unpaid: 'Store checkouts left open', shop_failing: 'Shops whose card is failing', shop_leaving: 'Shops that cancelled and are still in',
  shop_overdue: 'Shop invoices past due', shop_unopened: 'Shop plans opened and not paid',
};
const MOVE: Readonly<Record<string, string>> = {
  territory: 'Go back to your cells', play_quad: 'Play Quad', sponsor_offer: 'The shop offer', plus_offer: 'The Afterclass+ offer', store_offer: 'The store offer', none: 'Show no card',
};
const TEST: Readonly<Record<JudgedId, string>> = { 'P-01': 'Showing where cells changed', 'O-01': 'Picking which offer to show', 'M-01': 'The learning feed', 'C-01': 'The brain choosing the card', 'W-01': 'The win back message' };
const CENTS_TESTS: ReadonlySet<JudgedId> = new Set(['C-01', 'W-01']);

const n = (x: number): string => x.toLocaleString('en-US');
const many = (x: number, one: string, more = `${one}s`): string => `${n(x)} ${x === 1 ? one : more}`;
/** Cents as money: "$12.50", "-$3.00", "12.00 EUR". */
export function dollars(cents: number, currency = 'usd'): string {
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${cents < 0 ? '-' : ''}${currency === 'usd' ? `$${text}` : `${text} ${currency.toUpperCase()}`}`;
}
const signed = (cents: number): string => `${cents > 0 ? '+' : ''}${dollars(cents)}`;
/** Fractions of a cent matter when the brain scores one card. */
const small = (cents: number): string => `${cents.toFixed(1)} cents`;
const share = (x: number): string => `${(x * 100).toFixed(1)}%`;
const each = (cents: number, players: number): string => dollars(Math.round(cents / players));

/** Why one source's net moved between two windows. The three parts add up to the change, to the cent. */
export function moneyMoved(now: MoneyLine | undefined, before: MoneyLine | undefined): { readonly change: number; readonly payments: number; readonly size: number; readonly reversed: number } {
  const [p1, p0] = [now?.payments ?? 0, before?.payments ?? 0];
  const [paid1, paid0] = [now?.paid ?? 0, before?.paid ?? 0];
  const reversed = (before?.reversed ?? 0) - (now?.reversed ?? 0);
  // With no payments before (or now) there is no average to compare: all of it is the number of payments.
  const usual = p0 > 0 ? paid0 / p0 : p1 > 0 ? paid1 / p1 : 0;
  const payments = p1 === 0 ? -paid0 : Math.round((p1 - p0) * usual);
  const size = paid1 - paid0 - payments;
  return { change: paid1 - paid0 + reversed, payments, size, reversed };
}

const written = (id: JudgedId, m: Measure | null): string => {
  if (m === null) return 'not measured';
  const of = CENTS_TESTS.has(id) ? (x: number) => dollars(Math.round(x)) : share;
  return `${of(m.value)} (${of(m.low)} to ${of(m.high)})`;
};

function testFact(t: StaffExperiment): BoardFact {
  const base = { id: `test.${t.id}`, section: 'tests' as const, label: TEST[t.id], from: 'experiment_reads' };
  const last = [...t.reads].reverse().find((r) => r.kind === 'read' || r.verdict === 'stopped');
  const none = (says: string): BoardFact => ({ ...base, value: null, says, state: 'unmeasured' });
  if (t.state === 'waiting') return none(`${t.id} has not started.`);
  if (t.state === 'changed') return none(`${t.id} is not read: its plan changed after it started on ${t.startedAt?.slice(0, 10)}.`);
  // Numbers from before the read date are never shown: looking early is how a test fools its reader.
  if (!last) return none(`${t.id} started ${t.startedAt?.slice(0, 10)} and is read on ${t.nextRead?.slice(0, 10)}. Nothing is said before then.`);
  const arm = (a: ArmReading): string => `${written(t.id, a.metric)} over ${many(a.players, 'player')}`;
  const after = t.winner === null ? ` Read again on ${t.nextRead?.slice(0, 10)}.` : ` Winner: ${t.winner}.`;
  const verdict = { met: 'The new way won', not_met: 'The new way did not win', short: 'Too few players to say', stopped: 'Stopped early', fine: 'Fine so far' }[last.verdict];
  return {
    ...base, state: 'live', value: verdict,
    says: `${t.id}, started ${t.startedAt?.slice(0, 10)}, read ${last.at.slice(0, 10)}: ${last.because}. ${t.plan.metric}: ${t.plan.test} ${arm(last.numbers.test)}, ${t.plan.control} ${arm(last.numbers.control)}.${after}`,
  };
}

/** What nothing on record can answer yet, always listed, so a missing number is never read as zero. */
const GAPS: ReadonlyArray<readonly [id: string, label: string, says: string]> = [
  ['fees', 'Stripe’s fees and sales tax', 'Every amount here is what was charged. Stripe’s reports hold fees and tax.'],
  ['refunds', 'Part refunds and Afterclass+ refunds', 'No record here holds them. A store purchase taken back in full is counted.'],
  ['costs', 'What a player costs', 'Nothing records the cost of running the servers per player, so this is income, not profit.'],
  ['minors', 'Players under 18 by feature', 'Their visits are kept with no account attached, on purpose. They are not in the money by feature.'],
  ['cards', 'Money per shop card', 'A shop pays for its plan or its invoice, not per card shown, so no dollars are tied to one card.'],
];

/** Every fact on the board, in the order the page lists them. */
export function boardFacts(b: BoardInput): BoardFact[] {
  const facts: BoardFact[] = [];
  const cash: FactState = b.test ? 'test' : 'live';
  const period = `the last ${many(b.days, 'day')}`;
  const add = (section: BoardSection, id: string, label: string, value: string | null, says: string, state: FactState, from: string): void => void facts.push({ id, section, label, value, says, state, from });

  // Money in: one line per source and currency, then what that is per player.
  const usd = (lines: readonly MoneyLine[], source: MoneySource): MoneyLine | undefined => lines.find((l) => l.source === source && l.currency === 'usd');
  const total = b.lines.reduce((sum, l) => sum + (l.currency === 'usd' ? l.net : 0), 0);
  add('money', 'money.total', 'All money in', dollars(total), `Everything in US dollars over ${period}, less what was taken back.`, cash, 'money_events');
  for (const l of b.lines) {
    const id = l.currency === 'usd' ? `money.${l.source}` : `money.${l.source}.${l.currency}`;
    add('money', id, l.currency === 'usd' ? SOURCE[l.source] : `${SOURCE[l.source]}, in ${l.currency.toUpperCase()}`, dollars(l.net, l.currency),
      `${many(l.payments, 'payment')} worth ${dollars(l.paid, l.currency)}, and ${dollars(l.reversed, l.currency)} taken back.`, cash, 'money_events');
  }
  if (b.players.players > 0) {
    add('money', 'money.player', 'Per player', each(b.players.cents, b.players.players),
      `Players paid ${dollars(b.players.cents)} over ${period}; ${many(b.players.players, 'player')} played. Shops’ money is not in it.`, cash, 'money_events, active_days');
    add('money', 'money.payers', 'Players who paid', n(b.players.payers), `Of ${many(b.players.players, 'player')} who played over ${period}.`, cash, 'money_events, active_days');
  } else add('money', 'money.player', 'Per player', null, `Nobody played over ${period}.`, 'unmeasured', 'active_days');
  if (b.audit.missing + b.audit.extra > 0) {
    add('money', 'money.audit', 'The ledger disagrees', n(b.audit.missing + b.audit.extra), `${many(b.audit.missing, 'payment')} on record with no line in the ledger, and ${many(b.audit.extra, 'line')} with no payment.`, 'live', 'money_events');
  }

  // Why it moved, source by source.
  for (const source of MONEY_SOURCES) {
    const [now, then] = [usd(b.lines, source), usd(b.before, source)];
    if (!now && !then) continue;
    const m = moneyMoved(now, then);
    const parts = [
      ...(m.payments === 0 ? [] : [`${signed(m.payments)} from ${m.payments > 0 ? 'more' : 'fewer'} payments (${n(then?.payments ?? 0)} to ${n(now?.payments ?? 0)})`]),
      ...(m.size === 0 ? [] : [`${signed(m.size)} from a ${m.size > 0 ? 'higher' : 'lower'} average payment`]),
      ...(m.reversed === 0 ? [] : [`${signed(m.reversed)} from ${m.reversed > 0 ? 'less' : 'more'} taken back`]),
    ];
    add('why', `why.${source}`, SOURCE[source], signed(m.change), `Against the ${many(b.days, 'day')} before: ${parts.length > 0 ? parts.join(', ') : 'no change'}.`, cash, 'money_events');
  }

  // Money by feature: who opened it, and what those players paid. It travels with the feature; it is not caused by it.
  const rows = b.features.flatMap((r) => (BOARD_FEATURES[r.feature] ? [{ ...r, label: BOARD_FEATURES[r.feature]!.label }] : []));
  for (const r of rows.filter((x) => x.players >= BOARD_MIN_PLAYERS).sort((x, y) => y.cents / y.players - x.cents / x.players || y.players - x.players || (x.label < y.label ? -1 : 1))) {
    add('features', `feature.${r.feature}`, r.label, `${each(r.cents, r.players)} a player`,
      `${many(r.players, 'player')} opened it in the last ${many(b.featureDays, 'day')}, and ${n(r.payers)} of them paid ${dollars(r.cents)} for anything at all. It says who pays, not what made them.`, cash, 'sittings, money_events');
  }
  const thin = rows.filter((r) => r.players < BOARD_MIN_PLAYERS);
  if (thin.length > 0) add('features', 'feature.thin', 'Too few players to show', null, `${thin.map((r) => r.label).sort().join(', ')}: under ${BOARD_MIN_PLAYERS} players each.`, 'unmeasured', 'sittings');

  // Money by offer on the homepage card.
  for (const o of b.offers) {
    const paid = b.offerMoney.find((m) => m.action === o.action);
    const seen = `Shown on ${many(o.shown, 'player-day')} over ${period} and followed on ${n(o.followed)}.`;
    if (!Object.values(MONEY_OFFER).includes(o.action)) add('offers', `offer.${o.action}`, MOVE[o.action] ?? o.action, null, `${seen} No payment is tied to it.`, 'unmeasured', 'decisions');
    else {
      add('offers', `offer.${o.action}`, MOVE[o.action] ?? o.action, dollars(paid?.cents ?? 0), `${seen} ${many(paid?.payments ?? 0, 'payment')} came within 24 hours of seeing it. Some would have come anyway.`, cash, 'decisions, money_events');
    }
  }

  for (const l of b.leaks) {
    add('leaks', `leak.${l.id}`, LEAK[l.id], dollars(l.cents),
      `${many(l.count, 'payment')} at stake${l.unpriced > 0 ? `, ${n(l.unpriced)} of them with no price on record` : ''}. ${l.worth === null || l.comesBack?.rate == null ? 'How much comes back is not measured yet.' : `${share(l.comesBack.rate)} came back before, so at least ${dollars(l.worth)} can be expected.`}`, cash, 'the leak finder');
  }

  // The brain over the last day: what it picked is counted, what it expects is a forecast. Never one line.
  const MODE = { watching: 'It only watches: the fixed rules choose.', live: 'It chooses for its half of the players.', won: 'It won its test and chooses for everyone it may.', lost: 'It lost its test and chooses for nobody.' } as const;
  const cards = b.brain.picks.reduce((sum, p) => sum + p.cards, 0);
  if (cards === 0) add('brain', 'brain.none', 'Its picks', null, `${MODE[b.brain.mode]} It had no card with a choice in the last day.`, 'unmeasured', 'decisions');
  for (const p of b.brain.picks) {
    const label = MOVE[p.action] ?? p.action;
    add('brain', `brain.${p.action}`, label, `${n(p.cards)} of ${n(cards)}`,
      `Its pick on ${many(p.cards, 'card')} in the last day${p.random > 0 ? `, ${n(p.random)} at random to keep learning` : ''}. Players saw that pick on ${n(p.shown)} and followed ${n(p.followed)}. ${MODE[b.brain.mode]}`, 'live', 'decisions');
    if (p.today !== null && p.later !== null) {
      add('brain', `brain.${p.action}.why`, `Why: ${label}`, small(p.today + p.later),
        `It expects ${small(p.today)} today and ${small(p.later)} from later visits${p.next === null ? '. No other move was allowed.' : `, against ${small(p.next)} for its next best. It takes off some for how unsure it is.`}`, 'guess', 'decisions.thought');
    }
  }

  if (b.tests === null) add('tests', 'test.none', 'Tests', null, 'A test runs over every campus, so only the operator sees its numbers.', 'unmeasured', 'experiment_reads');
  else for (const t of b.tests) facts.push(testFact(t));

  for (const [id, label, says] of GAPS) add('gaps', `gap.${id}`, label, null, says, 'unmeasured', 'nothing');
  return facts;
}

// ---- Ask the machine why -----------------------------------------------------------------------------

export const ASK_MAX_CHARS = 200;
export const ASK_MAX_LINES = 5;
const LINE_MAX_CHARS = 400;

/** POST /api/v1/staff/board/ask. `unsure`: it had nothing it could stand behind, and says nothing. */
export interface StaffAskResponse {
  readonly answer: 'cited' | 'unsure';
  readonly lines: ReadonlyArray<{ readonly text: string; readonly cites: readonly string[] }>;
  /** Every fact the lines cite, in full: the reader checks the answer against them. */
  readonly facts: readonly BoardFact[];
  readonly model: string;
}

export const ASK_PROMPT = [
  'You explain a business’s numbers to its staff. You are given facts, one per line: id | kind | label | value | detail.',
  'Answer the question using only those facts. Reply with JSON only: {"lines":[{"text":"one plain sentence","cites":["fact id"]}]}.',
  `At most ${ASK_MAX_LINES} lines. Every line cites the ids it rests on. Copy numbers exactly as the cited facts write them; never work out, round or add a number.`,
  'Kind "guess" is a forecast: say "it expects". Kind "test" is not real money: say so. Kind "unmeasured" means nobody knows.',
  'Two things moving together does not say one caused the other. If the facts do not answer the question, reply {"lines":[]}.',
].join(' ');

const line = (f: BoardFact): string => `${f.id} | ${f.state} | ${f.label} | ${f.value ?? 'none'} | ${f.says}`;
export const askInput = (question: string, facts: readonly BoardFact[]): string => `Facts:\n${facts.map(line).join('\n')}\n\nQuestion: ${question}`;

const NUMBERS = /\d+(?:,\d{3})*(?:\.\d+)?/g;
// Numbers in words slip past digits: a line using one the facts do not is refused with the rest.
const WORDS = /\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|hundreds?|thousands?|millions?|half|halved|doubled?|tripled?|twice|quarter|thirds?)\b/gi;
const numbersIn = (text: string): string[] => [...(text.match(NUMBERS) ?? []), ...(text.match(WORDS) ?? []).map((w) => w.toLowerCase())];

/**
 * The model's answer, or null when any part of it cannot be stood behind: it is not the JSON asked for, a
 * line cites nothing or something that is not on the board, or a line holds a number none of its facts do.
 * One bad line refuses the whole answer, since the rest came from the same place.
 */
export function readAnswer(raw: string, facts: readonly BoardFact[]): StaffAskResponse['lines'] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
  const lines = (parsed as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > ASK_MAX_LINES) return null;
  const known = new Map(facts.map((f) => [f.id, f]));
  const out: Array<{ text: string; cites: string[] }> = [];
  for (const l of lines as unknown[]) {
    const { text, cites } = (l ?? {}) as { text?: unknown; cites?: unknown };
    if (typeof text !== 'string' || text.trim() === '' || text.length > LINE_MAX_CHARS || !Array.isArray(cites) || cites.length === 0) return null;
    const cited = (cites as unknown[]).map((id) => (typeof id === 'string' ? known.get(id) : undefined));
    if (cited.some((f) => f === undefined)) return null;
    const allowed = new Set((cited as BoardFact[]).flatMap((f) => numbersIn(line(f))));
    if (numbersIn(text).some((x) => !allowed.has(x))) return null;
    out.push({ text: text.trim(), cites: [...new Set(cites as string[])] });
  }
  return out;
}
