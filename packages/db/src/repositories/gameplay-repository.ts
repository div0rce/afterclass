// @quad/db — storage for Quad's arcade gameplay (ADR-0012, docs/GAMEPLAY.md): each player's battery
// and power-ups, shields, stored events, the director's record and a tenant's rule overrides.
//
// The rules themselves are not here. Every command is one transaction that takes the same
// per-canvas advisory lock as a placement, reads the facts with the DATABASE clock, hands them to a
// `decide` callback (the pure rules in @quad/core, called by apps/api) and writes what it answers.
// So a battery can never be overdrawn, a power-up never spent twice and a shield never raised over
// another by two requests that race: on one canvas they run one after the other.
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from '../platform/shared.js';
import { isUniqueViolation, realPlayer } from '../platform/shared.js';

export interface GameCanvasRow {
  readonly id: string;
  readonly tenantId: string;
  readonly status: string;
  readonly width: number;
  readonly height: number;
  readonly endsAt: Date | null;
}

export interface PlayerStateRow {
  /** One [spentAtMs, backAtMs] pair per spent charge that is not back yet. A stored pair is never rewritten. */
  readonly refills: ReadonlyArray<readonly [number, number]>;
  /** When a charge was last spent. */
  readonly spentAt: Date | null;
  readonly placements: number;
  readonly powerups: readonly string[];
  readonly freeAt: Date | null;
  readonly supplyEventId: string | null;
}

export interface ShieldRow {
  readonly id: string;
  readonly userId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

export interface ZoneRow {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface GameEventRow {
  readonly id: string;
  readonly canvasId: string;
  readonly kind: string;
  readonly source: string;
  readonly announcedAt: Date;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly params: unknown;
  readonly zone: ZoneRow | null;
  readonly major: boolean;
  readonly createdBy: string | null;
  readonly cancelledAt: Date | null;
  readonly notBefore: Date | null;
}

/** Everything the rules look at for one player on one canvas, read at one instant. */
export interface GameFacts {
  /** The database clock: the only clock a rule is judged by. */
  readonly now: Date;
  readonly canvas: GameCanvasRow;
  readonly state: PlayerStateRow | null;
  /** An unexpired Rally buff for this player on this canvas. */
  readonly rally: { readonly startsAt: Date; readonly expiresAt: Date } | null;
  readonly shields: readonly ShieldRow[];
  readonly events: readonly GameEventRow[];
}

/** How far back facts are read: ended shields for the relock rule (0: only shields that still stand). */
export interface Lookback {
  readonly shieldMs: number;
}

export interface PlaceInput {
  readonly tenantId: string;
  readonly canvasId: string;
  readonly actorUserId: string;
  readonly x: number;
  readonly y: number;
  readonly color: number;
  readonly idempotencyKey: string;
  readonly burst: boolean;
}

export interface PlacedCell {
  readonly x: number;
  readonly y: number;
  readonly color: number;
  readonly seq: number;
  readonly placedAt: Date;
}

/** What a placement was, beyond its cells. Stored on its first event so a replay answers the same. */
export interface PlacementNote {
  readonly free?: boolean;
  readonly burst?: number;
  readonly at?: readonly [number, number];
  readonly earned?: readonly string[];
  readonly lost?: readonly string[];
}

export interface PlaceWrite {
  readonly ok: true;
  readonly cells: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  readonly state: PlayerStateRow;
  readonly note: PlacementNote;
}

export interface StoredPlacement {
  readonly actorUserId: string;
  readonly cells: readonly PlacedCell[];
  readonly note: PlacementNote;
}

export type PlaceResult<R> =
  | { readonly kind: 'placed'; readonly placement: StoredPlacement; readonly facts: GameFacts; readonly state: PlayerStateRow }
  | { readonly kind: 'duplicate'; readonly placement: StoredPlacement }
  | { readonly kind: 'idempotency_conflict' }
  | { readonly kind: 'inactive' }
  | { readonly kind: 'refused'; readonly refusal: R };

export interface PowerupInput {
  readonly tenantId: string;
  readonly canvasId: string;
  readonly userId: string;
  readonly kind: string;
  readonly idempotencyKey: string;
  /** What was asked, so the same key with a different request is refused, not replayed. */
  readonly fingerprint: string;
}

export interface PowerupWrite {
  readonly ok: true;
  readonly state: PlayerStateRow;
  readonly shield?: ZoneRow & { readonly endsAt: Date };
}

export type PowerupResult<R> =
  | { readonly kind: 'used' | 'duplicate'; readonly shield: ShieldRow | null; readonly facts: GameFacts | null; readonly state: PlayerStateRow | null }
  | { readonly kind: 'idempotency_conflict' }
  | { readonly kind: 'inactive' }
  | { readonly kind: 'refused'; readonly refusal: R };

export interface NewEvent {
  readonly kind: string;
  readonly source: 'director' | 'admin';
  readonly announcedAt: Date;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly params: Record<string, number>;
  readonly major?: boolean;
  readonly createdBy?: string;
  readonly notBefore?: Date;
  /** Land Rush: side of a zone, and the pick among them given the painted cells per zone ("bx,by" → count). */
  readonly zone?: { readonly size: number; readonly pick: (painted: ReadonlyMap<string, number>, eventId: string) => ZoneRow };
}

export interface AuditInput {
  readonly tenantId: string;
  readonly actorUserId: string;
  readonly actionType: string;
  readonly targetRef: string;
  /** What changed, in words or JSON. The same key with a different reason is a conflict. */
  readonly reason: string;
  readonly idempotencyKey: string;
}

export type Audited<T> = { readonly kind: 'applied'; readonly value: T } | { readonly kind: 'replayed' } | { readonly kind: 'conflict' };

export interface DecisionInput {
  readonly tenantId: string;
  readonly canvasId: string;
  readonly minute: Date;
  readonly fired: string | null;
  readonly reason: string;
  readonly inputs: Record<string, unknown>;
  readonly event?: NewEvent;
}

export interface DecisionRow {
  readonly minute: Date;
  readonly fired: string | null;
  readonly reason: string;
  readonly inputs: unknown;
  readonly eventId: string | null;
}

const EVENT_SELECT = {
  id: true, canvasId: true, kind: true, source: true, announcedAt: true, startsAt: true, endsAt: true, params: true,
  zoneX: true, zoneY: true, zoneW: true, zoneH: true, major: true, createdBy: true, cancelledAt: true, notBefore: true,
} as const;
type SelectedEvent = Prisma.QuadEventGetPayload<{ select: typeof EVENT_SELECT }>;

function toEvent(e: SelectedEvent): GameEventRow {
  const { zoneX, zoneY, zoneW, zoneH, ...rest } = e;
  return { ...rest, zone: zoneX !== null && zoneY !== null && zoneW !== null && zoneH !== null ? { x: zoneX, y: zoneY, w: zoneW, h: zoneH } : null };
}

const STATE_SELECT = { refills: true, spentAt: true, placements: true, powerups: true, freeAt: true, supplyEventId: true } as const;
type SelectedState = Prisma.QuadPlayerStateGetPayload<{ select: typeof STATE_SELECT }>;

/** A stored row as the rules read it. Anything in `refills` that is not a pair of numbers is dropped, never guessed at. */
function toState(row: SelectedState): PlayerStateRow {
  const pairs = Array.isArray(row.refills) ? row.refills : [];
  const refills = pairs.flatMap((p): Array<readonly [number, number]> => (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' ? [[p[0], p[1]]] : []));
  return { refills, spentAt: row.spentAt, placements: row.placements, powerups: row.powerups, freeAt: row.freeAt, supplyEventId: row.supplyEventId };
}
const SHIELD_SELECT = { id: true, userId: true, x: true, y: true, w: true, h: true, startsAt: true, endsAt: true } as const;

const lockCanvas = (tx: Tx, canvasId: string): Promise<number> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${canvasId})::bigint)`;

async function dbNow(conn: Conn): Promise<Date> {
  const [row] = await conn.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
  if (!row) throw new Error('Database clock query returned no row.');
  return row.now;
}

async function readFacts(conn: Conn, canvasId: string, userId: string | null, look: Lookback): Promise<GameFacts | null> {
  const now = await dbNow(conn);
  const canvas = await conn.canvas.findUnique({ where: { id: canvasId }, select: { id: true, tenantId: true, status: true, width: true, height: true, endsAt: true } });
  if (!canvas) return null;
  const [state, rally, shields, events] = await Promise.all([
    userId ? conn.quadPlayerState.findUnique({ where: { canvasId_userId: { canvasId, userId } }, select: STATE_SELECT }) : null,
    userId
      ? conn.gameBuff.findFirst({
          where: { userId, gameId: 'quad', instanceId: canvasId, kind: 'rally', startsAt: { lte: now }, expiresAt: { gt: now } },
          orderBy: { expiresAt: 'desc' },
          select: { startsAt: true, expiresAt: true },
        })
      : null,
    conn.quadShield.findMany({ where: { canvasId, endsAt: { gt: new Date(now.getTime() - look.shieldMs) } }, select: SHIELD_SELECT }),
    conn.quadEvent.findMany({ where: { canvasId, cancelledAt: null, endsAt: { gt: now } }, orderBy: { startsAt: 'asc' }, select: EVENT_SELECT }),
  ]);
  return { now, canvas, state: state && toState(state), rally, shields, events: events.map(toEvent) };
}

async function saveState(tx: Tx, tenantId: string, canvasId: string, userId: string, state: PlayerStateRow): Promise<void> {
  const data = { refills: state.refills.map(([from, until]) => [from, until]), spentAt: state.spentAt, placements: state.placements, powerups: [...state.powerups], freeAt: state.freeAt, supplyEventId: state.supplyEventId };
  await tx.quadPlayerState.upsert({ where: { canvasId_userId: { canvasId, userId } }, create: { tenantId, canvasId, userId, ...data }, update: data });
}

/** Painted cells per aligned zone of `size`, keyed "bx,by". Zones with nothing painted are absent. */
async function paintedByZone(conn: Conn, canvasId: string, size: number): Promise<Map<string, number>> {
  const rows = await conn.$queryRaw<Array<{ bx: number; by: number; n: number }>>`
    SELECT (x / ${size})::int AS bx, (y / ${size})::int AS by, count(*)::int AS n FROM pixels WHERE canvas_id = ${canvasId} GROUP BY 1, 2`;
  return new Map(rows.map((r) => [`${r.bx},${r.by}`, Number(r.n)]));
}

/** Insert an event. With a `zone` whose start has come, the zone is picked now, under the canvas lock. */
async function insertEvent(tx: Tx, tenantId: string, canvasId: string, e: NewEvent, now: Date): Promise<GameEventRow> {
  const created = await tx.quadEvent.create({
    data: {
      tenantId, canvasId, kind: e.kind, source: e.source, announcedAt: e.announcedAt, startsAt: e.startsAt, endsAt: e.endsAt, params: e.params,
      major: e.major ?? false, createdBy: e.createdBy ?? null, notBefore: e.notBefore ?? null,
    },
    select: EVENT_SELECT,
  });
  if (!e.zone || e.startsAt > now) return toEvent(created);
  const zone = e.zone.pick(await paintedByZone(tx, canvasId, e.zone.size), created.id);
  return toEvent(await tx.quadEvent.update({ where: { id: created.id }, data: { zoneX: zone.x, zoneY: zone.y, zoneW: zone.w, zoneH: zone.h }, select: EVENT_SELECT }));
}

/** Stored events (not cancelled) that overlap a stretch of time. */
const overlapping = (conn: Conn, canvasId: string, from: Date, to: Date): Promise<number> =>
  conn.quadEvent.count({ where: { canvasId, cancelledAt: null, announcedAt: { lt: to }, endsAt: { gt: from } } });

function noteOf(payload: unknown): PlacementNote {
  const g = payload && typeof payload === 'object' ? (payload as { g?: unknown }).g : undefined;
  return g && typeof g === 'object' ? (g as PlacementNote) : {};
}

/** True when a stored placement is the one this request describes (same player, same target, same color, same kind). */
function samePlacement(stored: StoredPlacement, input: PlaceInput): boolean {
  const first = stored.cells[0];
  if (!first || stored.actorUserId !== input.actorUserId || first.color !== input.color) return false;
  const burst = (stored.note.burst ?? 0) > 0;
  const at = burst ? stored.note.at : ([first.x, first.y] as const);
  return burst === input.burst && at?.[0] === input.x && at[1] === input.y;
}

// ---- Group commit (docs/PERFORMANCE.md §21c, ADR-0019) ---------------------------------------------

/** One placement in a batch: what was asked, and the rules' verdict on the facts the batch hands it. */
export interface BatchItem<R> {
  readonly input: PlaceInput;
  readonly decide: (facts: GameFacts) => PlaceWrite | R;
}

/** A placement's own answer in a batch. `error`: its `decide` threw; the others were not affected. */
export type BatchOutcome<R> = PlaceResult<R> | { readonly kind: 'error'; readonly error: unknown };

/** What a batch reads under the canvas lock before deciding, once for the whole batch. */
export interface BatchBase {
  readonly now: Date;
  readonly canvas: GameCanvasRow | null;
  readonly shields: readonly ShieldRow[];
  readonly events: readonly GameEventRow[];
  /** Stored state of the batch's players (absent: never placed here). */
  readonly states: ReadonlyMap<string, PlayerStateRow>;
  readonly rallies: ReadonlyMap<string, { readonly startsAt: Date; readonly expiresAt: Date }>;
  /** The canvas's last sequence number. */
  readonly seq: number;
  /** What each of the batch's keys already names: a placement, or a command that is not one. */
  readonly keys: ReadonlyMap<string, StoredPlacement | 'other'>;
}

/** One PixelPlaced to append. `prevColor` undefined: the batch paints the cell for the first time, so its stored colour is the previous one. */
export interface BatchEvent {
  readonly item: number;
  readonly actorUserId: string;
  readonly x: number;
  readonly y: number;
  readonly color: number;
  readonly seq: number;
  readonly prevColor: number | undefined;
  /** A Burst's other cell: the seq of its command's first cell. Null on a command's first cell. */
  readonly burstOf: number | null;
  readonly note: PlacementNote;
}

export interface BatchFold<R> {
  readonly results: Array<BatchOutcome<R>>;
  /** In seq order. */
  readonly events: readonly BatchEvent[];
  /** Each player's state after their last placement in the batch. */
  readonly states: ReadonlyMap<string, PlayerStateRow>;
}

/** A state as re-reading the row `saveState` writes would give it back. */
export const asStored = (s: PlayerStateRow): PlayerStateRow =>
  toState({ refills: s.refills.map(([from, until]) => [from, until]), spentAt: s.spentAt, placements: s.placements, powerups: [...s.powerups], freeAt: s.freeAt, supplyEventId: s.supplyEventId });

/**
 * The pure middle of a batch: each placement decided in arrival order, as one at a time would be.
 * A player's facts carry their earlier placements in the batch, as a re-read would; a key is taken
 * only by an accepted placement; seqs follow arrival order; a cell painted twice chains its previous
 * colours. Nothing is written here, so a `decide` that throws fails only its own item.
 */
export function foldBatch<R extends { readonly ok: false }>(base: BatchBase, items: ReadonlyArray<BatchItem<R>>): BatchFold<R> {
  const results: Array<BatchOutcome<R>> = [];
  const events: BatchEvent[] = [];
  const states = new Map<string, PlayerStateRow>();
  const taken = new Map<string, StoredPlacement>();
  const painted = new Map<string, number>();
  let seq = base.seq;
  const canvas = base.canvas?.status === 'active' ? base.canvas : null;
  items.forEach(({ input, decide }, item) => {
    const prior = taken.get(input.idempotencyKey) ?? base.keys.get(input.idempotencyKey);
    if (prior === 'other') return void results.push({ kind: 'idempotency_conflict' });
    if (prior) return void results.push(samePlacement(prior, input) ? { kind: 'duplicate', placement: prior } : { kind: 'idempotency_conflict' });
    if (!canvas) return void results.push({ kind: 'inactive' });
    const { actorUserId, color } = input;
    const facts: GameFacts = {
      now: base.now, canvas, state: states.get(actorUserId) ?? base.states.get(actorUserId) ?? null,
      rally: base.rallies.get(actorUserId) ?? null, shields: base.shields, events: base.events,
    };
    let verdict: PlaceWrite | R;
    try {
      verdict = decide(facts);
    } catch (error) {
      return void results.push({ kind: 'error', error });
    }
    if (!verdict.ok) return void results.push({ kind: 'refused', refusal: verdict });
    const { note } = verdict;
    const first = seq + 1;
    const cells = verdict.cells.map(({ x, y }): PlacedCell => {
      seq += 1;
      events.push({ item, actorUserId, x, y, color, seq, prevColor: painted.get(`${x},${y}`), burstOf: seq === first ? null : first, note });
      painted.set(`${x},${y}`, color);
      return { x, y, color, seq, placedAt: base.now };
    });
    const placement: StoredPlacement = { actorUserId, cells, note };
    taken.set(input.idempotencyKey, placement);
    states.set(actorUserId, asStored(verdict.state));
    results.push({ kind: 'placed', placement, facts, state: verdict.state });
  });
  return { results, events, states };
}

/** Where a batch's time went: waiting for the canvas lock (pool and BEGIN included), holding it until COMMIT, and the COMMIT itself. */
export interface BatchTiming {
  readonly lockWaitMs: number;
  readonly bodyMs: number;
  readonly commitMs: number;
}

const epochMs = (d: Date | null): number | null => (d === null ? null : d.getTime());

/** Epoch milliseconds (a JSON number or a parameter) to the UTC `timestamp(3)` Prisma stores. */
const STAMP = (expr: Prisma.Sql): Prisma.Sql => Prisma.sql`(to_timestamp(${expr}::float8 / 1000) AT TIME ZONE 'UTC')`;

/**
 * A batch's writes, a few statements whatever its size: every command's first event (their keys
 * are the commands'), then a Burst's other cells (keyed by their first event's id, as `place` keys
 * them), the projection with one row per cell (the highest seq: Postgres refuses to update one row
 * twice in a statement, and the projection is the last writer anyway), and one state row per player.
 */
async function appendBatch<R>(tx: Tx, tenantId: string, canvasId: string, items: ReadonlyArray<BatchItem<R>>, fold: BatchFold<R>, now: Date): Promise<void> {
  const { events } = fold;
  const painted = [...new Map(events.filter((e) => e.prevColor === undefined).map((e) => [`${e.x},${e.y}`, e])).values()];
  const stored = painted.length === 0 ? [] : await tx.$queryRaw<Array<{ x: number; y: number; color: number }>>`
    SELECT p.x, p.y, p.color FROM pixels p JOIN unnest(${painted.map((e) => e.x)}::int[], ${painted.map((e) => e.y)}::int[]) AS c(x, y) ON p.x = c.x AND p.y = c.y
    WHERE p.canvas_id = ${canvasId}`;
  const was = new Map(stored.map((p) => [`${p.x},${p.y}`, p.color]));
  const row = (e: BatchEvent, idempotencyKey: string, payload: object | undefined) => ({
    tenantId, canvasId, actorUserId: e.actorUserId, type: 'PixelPlaced', seq: e.seq, x: e.x, y: e.y, newColor: e.color, schemaVersion: 1,
    prevColor: e.prevColor === undefined ? (was.get(`${e.x},${e.y}`) ?? null) : e.prevColor,
    // The database clock the batch was judged by, as `place` stamps its events.
    createdAt: now, idempotencyKey,
    ...(payload ? { payload } : {}),
    ...(e.burstOf === null ? {} : { burstOf: e.burstOf }),
  });
  const ids = new Map<number, string>();
  const heads = events.filter((e) => e.burstOf === null);
  if (heads.length > 0) {
    const created = await tx.pixelEvent.createManyAndReturn({
      data: heads.map((e) => row(e, items[e.item]?.input.idempotencyKey ?? '', Object.keys(e.note).length > 0 ? { g: e.note } : undefined)),
      select: { id: true, seq: true },
    });
    for (const c of created) ids.set(c.seq, c.id);
  }
  const tails = events.filter((e) => e.burstOf !== null);
  if (tails.length > 0) {
    const created = await tx.pixelEvent.createManyAndReturn({
      data: tails.map((e) => row(e, `burst:${ids.get(e.burstOf ?? 0) ?? ''}:${e.seq - (e.burstOf ?? 0)}`, { g: { burstOf: e.burstOf } })),
      select: { id: true, seq: true },
    });
    for (const c of created) ids.set(c.seq, c.id);
  }
  if (ids.size !== events.length) throw new Error('A placement batch appended a different number of events than it decided.');
  const cells = [...new Map(events.map((e) => [`${e.x},${e.y}`, { x: e.x, y: e.y, color: e.color, owner: e.actorUserId, event: ids.get(e.seq), seq: e.seq }])).values()];
  if (cells.length > 0) {
    await tx.$executeRaw`
      INSERT INTO pixels (tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at)
      SELECT ${tenantId}, ${canvasId}, t.x, t.y, t.color, t.owner, t.event, t.seq, ${STAMP(Prisma.sql`${now.getTime()}`)}
      FROM jsonb_to_recordset(${JSON.stringify(cells)}::jsonb) AS t(x int, y int, color int, owner text, event text, seq int)
      ON CONFLICT (canvas_id, x, y) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, color = EXCLUDED.color, owner_user_id = EXCLUDED.owner_user_id,
        last_event_id = EXCLUDED.last_event_id, seq = EXCLUDED.seq, placed_at = EXCLUDED.placed_at`;
  }
  const players = [...fold.states].map(([u, s]) => ({ u, r: s.refills, s: epochMs(s.spentAt), n: s.placements, p: s.powerups, f: epochMs(s.freeAt), e: s.supplyEventId }));
  await tx.$executeRaw`
    INSERT INTO quad_player_state (canvas_id, user_id, tenant_id, refills, spent_at, placements, powerups, free_at, supply_event_id, updated_at)
    SELECT ${canvasId}, t.u, ${tenantId}, t.r, ${STAMP(Prisma.sql`t.s`)}, t.n,
      ARRAY(SELECT v FROM jsonb_array_elements_text(t.p) WITH ORDINALITY AS a(v, i) ORDER BY i), ${STAMP(Prisma.sql`t.f`)}, t.e, now()
    FROM jsonb_to_recordset(${JSON.stringify(players)}::jsonb) AS t(u text, r jsonb, s float8, n int, p jsonb, f float8, e text)
    ON CONFLICT (canvas_id, user_id) DO UPDATE SET refills = EXCLUDED.refills, spent_at = EXCLUDED.spent_at, placements = EXCLUDED.placements,
      powerups = EXCLUDED.powerups, free_at = EXCLUDED.free_at, supply_event_id = EXCLUDED.supply_event_id, updated_at = EXCLUDED.updated_at`;
}

export function createGameplayRepository(db: Db) {
  /** The placement a key already made, with every cell of a Burst. Null when the key is unused or is not a placement. */
  async function findPlacement(conn: Conn, tenantId: string, idempotencyKey: string): Promise<StoredPlacement | null> {
    const first = await conn.pixelEvent.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } },
      select: { canvasId: true, actorUserId: true, x: true, y: true, newColor: true, seq: true, createdAt: true, payload: true },
    });
    if (!first || first.x === null || first.y === null || first.newColor === null) return null; // only a coordinate placement is replayable
    const note = noteOf(first.payload);
    const cell = { x: first.x, y: first.y, color: first.newColor, seq: first.seq, placedAt: first.createdAt };
    if (!note.burst || note.burst < 2) return { actorUserId: first.actorUserId, cells: [cell], note };
    // A Burst's cells were appended back to back under the canvas lock, so they are the next sequence numbers.
    const rest = await conn.pixelEvent.findMany({
      where: { canvasId: first.canvasId, seq: { gt: first.seq, lt: first.seq + note.burst } },
      orderBy: { seq: 'asc' },
      select: { x: true, y: true, newColor: true, seq: true, createdAt: true },
    });
    return {
      actorUserId: first.actorUserId,
      cells: [cell, ...rest.flatMap((e) => (e.x !== null && e.y !== null && e.newColor !== null ? [{ x: e.x, y: e.y, color: e.newColor, seq: e.seq, placedAt: e.createdAt }] : []))],
      note,
    };
  }

  return {
    facts: (canvasId: string, userId: string | null, look: Lookback): Promise<GameFacts | null> => readFacts(db, canvasId, userId, look),
    findPlacement: (tenantId: string, idempotencyKey: string): Promise<StoredPlacement | null> => findPlacement(db, tenantId, idempotencyKey),
    samePlacement,

    /**
     * The ONLY path that appends placements. One transaction, serialized per canvas:
     * idempotency replay → canvas still active → facts at the database clock → `decide` (battery,
     * free placement, shields, Burst, power-up grant) → one PixelPlaced per painted cell with
     * consecutive sequence numbers → projection → the player's new state.
     */
    async place<R extends { readonly ok: false }>(input: PlaceInput, look: Lookback, decide: (facts: GameFacts) => PlaceWrite | R): Promise<PlaceResult<R>> {
      const { tenantId, canvasId, actorUserId, color, idempotencyKey } = input;
      return db.$transaction(async (tx): Promise<PlaceResult<R>> => {
        await lockCanvas(tx, canvasId);
        const replay = await findPlacement(tx, tenantId, idempotencyKey);
        if (replay) return samePlacement(replay, input) ? { kind: 'duplicate', placement: replay } : { kind: 'idempotency_conflict' };
        // The key may belong to something that is not a placement (a lifecycle event, a power-up).
        const [otherEvent, otherUse] = await Promise.all([
          tx.pixelEvent.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } }, select: { id: true } }),
          tx.quadPowerupUse.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } }, select: { id: true } }),
        ]);
        if (otherEvent || otherUse) return { kind: 'idempotency_conflict' };

        const facts = await readFacts(tx, canvasId, actorUserId, look);
        // Re-check the canvas is still active INSIDE the lock: a freeze that committed between the
        // service's lookup and here must reject the placement (lifecycle and append serialize).
        if (!facts || facts.canvas.status !== 'active') return { kind: 'inactive' };
        const verdict = decide(facts);
        if (!verdict.ok) return { kind: 'refused', refusal: verdict };

        const last = await tx.pixelEvent.findFirst({ where: { canvasId }, orderBy: { seq: 'desc' }, select: { seq: true } });
        let seq = last?.seq ?? 0;
        const cells: PlacedCell[] = [];
        const hasNote = Object.keys(verdict.note).length > 0;
        let firstId: string | null = null;
        // ponytail: a Burst is up to nine cells written one after the other while the canvas lock is held; batch the inserts if a Burst ever grows.
        for (const { x, y } of verdict.cells) {
          seq += 1;
          const prev = await tx.pixel.findUnique({ where: { canvasId_x_y: { canvasId, x, y } }, select: { color: true } });
          const event: { id: string; createdAt: Date } = await tx.pixelEvent.create({
            data: {
              tenantId, canvasId, actorUserId, type: 'PixelPlaced', seq, x, y, prevColor: prev?.color ?? null, newColor: color, schemaVersion: 1,
              // Stamped with the database clock the placement was judged by, so events, shields and
              // placements are all on one clock (the default would be this API node's own).
              createdAt: facts.now,
              // The command's key names its first event; a Burst's other cells get keys nobody can know in advance.
              idempotencyKey: firstId === null ? idempotencyKey : `burst:${firstId}:${cells.length}`,
              // A Burst's other cells are marked twice: in the payload (what replay and history read) and
              // in burst_of (what every count of plays filters on: one command is one play).
              ...(firstId === null
                ? hasNote ? { payload: { g: verdict.note } as object } : {}
                : { payload: { g: { burstOf: seq - cells.length } }, burstOf: seq - cells.length }),
            },
            select: { id: true, createdAt: true },
          });
          firstId ??= event.id;
          await tx.pixel.upsert({
            where: { canvasId_x_y: { canvasId, x, y } },
            create: { tenantId, canvasId, x, y, color, ownerUserId: actorUserId, lastEventId: event.id, seq, placedAt: event.createdAt },
            update: { tenantId, color, ownerUserId: actorUserId, lastEventId: event.id, seq, placedAt: event.createdAt },
          });
          cells.push({ x, y, color, seq, placedAt: event.createdAt });
        }
        await saveState(tx, tenantId, canvasId, actorUserId, verdict.state);
        return { kind: 'placed', placement: { actorUserId, cells, note: verdict.note }, facts, state: verdict.state };
      });
    },

    /**
     * Group commit: several placements on ONE canvas in one transaction under the same canvas lock,
     * so one WAL flush serves them all (docs/PERFORMANCE.md §21c, ADR-0019). Each is decided in
     * arrival order on facts that include the batch's earlier placements (`foldBatch`), so the
     * result is what `place` one at a time in that order would give, apart from sharing one database
     * clock. `results[i]` answers `items[i]`. A failed transaction rejects, and nothing is written.
     */
    async placeBatch<R extends { readonly ok: false }>(items: ReadonlyArray<BatchItem<R>>, look: Lookback, onTiming?: (t: BatchTiming) => void): Promise<Array<BatchOutcome<R>>> {
      const head = items[0]?.input;
      if (!head) return [];
      const { tenantId, canvasId } = head;
      if (items.some((i) => i.input.canvasId !== canvasId || i.input.tenantId !== tenantId)) throw new Error('A placement batch must be one canvas of one tenant.');
      const keys = [...new Set(items.map((i) => i.input.idempotencyKey))];
      const users = [...new Set(items.map((i) => i.input.actorUserId))];
      const begun = performance.now();
      let locked = begun;
      let written = begun;
      const results = await db.$transaction(async (tx): Promise<Array<BatchOutcome<R>>> => {
        await lockCanvas(tx, canvasId);
        locked = performance.now();
        // Every read below is of state other commands write under this lock, so it is read under it.
        const [usedEvents, usedPowerups] = await Promise.all([
          tx.pixelEvent.findMany({ where: { tenantId, idempotencyKey: { in: keys } }, select: { idempotencyKey: true } }),
          tx.quadPowerupUse.findMany({ where: { tenantId, idempotencyKey: { in: keys } }, select: { idempotencyKey: true } }),
        ]);
        const used = new Map<string, StoredPlacement | 'other'>(usedPowerups.map((u) => [u.idempotencyKey, 'other']));
        // ponytail: a reused key is a client retry, rare; read each one in full. Batch it if retries ever crowd a batch.
        for (const { idempotencyKey } of usedEvents) used.set(idempotencyKey, (await findPlacement(tx, tenantId, idempotencyKey)) ?? 'other');
        const now = await dbNow(tx);
        const [canvas, states, rallies, shields, events, last] = await Promise.all([
          tx.canvas.findUnique({ where: { id: canvasId }, select: { id: true, tenantId: true, status: true, width: true, height: true, endsAt: true } }),
          tx.quadPlayerState.findMany({ where: { canvasId, userId: { in: users } }, select: { userId: true, ...STATE_SELECT } }),
          tx.gameBuff.findMany({
            where: { userId: { in: users }, gameId: 'quad', instanceId: canvasId, kind: 'rally', startsAt: { lte: now }, expiresAt: { gt: now } },
            orderBy: { expiresAt: 'asc' },
            select: { userId: true, startsAt: true, expiresAt: true },
          }),
          tx.quadShield.findMany({ where: { canvasId, endsAt: { gt: new Date(now.getTime() - look.shieldMs) } }, select: SHIELD_SELECT }),
          tx.quadEvent.findMany({ where: { canvasId, cancelledAt: null, endsAt: { gt: now } }, orderBy: { startsAt: 'asc' }, select: EVENT_SELECT }),
          tx.pixelEvent.findFirst({ where: { canvasId }, orderBy: { seq: 'desc' }, select: { seq: true } }),
        ]);
        const fold = foldBatch<R>({
          now, canvas, shields, events: events.map(toEvent), seq: last?.seq ?? 0, keys: used,
          states: new Map(states.map((s) => [s.userId, toState(s)])),
          // Ascending by expiry, so the last one written per player is the latest, as `readFacts` picks.
          rallies: new Map(rallies.map((r) => [r.userId, { startsAt: r.startsAt, expiresAt: r.expiresAt }])),
        }, items);
        if (fold.states.size > 0) await appendBatch(tx, tenantId, canvasId, items, fold, now);
        written = performance.now();
        return fold.results;
      });
      onTiming?.({ lockWaitMs: locked - begun, bodyMs: written - locked, commitMs: performance.now() - written });
      return results;
    },

    /** Spend a power-up that is its own command (Second Wind, Shield). Same lock, same replay rule as a placement. */
    async usePowerup<R extends { readonly ok: false }>(input: PowerupInput, look: Lookback, decide: (facts: GameFacts) => PowerupWrite | R): Promise<PowerupResult<R>> {
      const { tenantId, canvasId, userId, idempotencyKey } = input;
      return db.$transaction(async (tx): Promise<PowerupResult<R>> => {
        await lockCanvas(tx, canvasId);
        const prior = await tx.quadPowerupUse.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } }, select: { userId: true, kind: true, detail: true } });
        if (prior) {
          const detail = (prior.detail ?? {}) as { fingerprint?: string; shieldId?: string };
          if (prior.userId !== userId || prior.kind !== input.kind || detail.fingerprint !== input.fingerprint) return { kind: 'idempotency_conflict' };
          const shield = detail.shieldId ? await tx.quadShield.findUnique({ where: { id: detail.shieldId }, select: SHIELD_SELECT }) : null;
          return { kind: 'duplicate', shield, facts: null, state: null };
        }
        if (await tx.pixelEvent.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } }, select: { id: true } })) return { kind: 'idempotency_conflict' };
        const facts = await readFacts(tx, canvasId, userId, look);
        if (!facts || facts.canvas.status !== 'active') return { kind: 'inactive' };
        const verdict = decide(facts);
        if (!verdict.ok) return { kind: 'refused', refusal: verdict };
        const shield = verdict.shield
          ? await tx.quadShield.create({
              data: { tenantId, canvasId, userId, x: verdict.shield.x, y: verdict.shield.y, w: verdict.shield.w, h: verdict.shield.h, startsAt: facts.now, endsAt: verdict.shield.endsAt },
              select: SHIELD_SELECT,
            })
          : null;
        await saveState(tx, tenantId, canvasId, userId, verdict.state);
        await tx.quadPowerupUse.create({ data: { tenantId, canvasId, userId, kind: input.kind, idempotencyKey, detail: { fingerprint: input.fingerprint, ...(shield ? { shieldId: shield.id } : {}) } } });
        return { kind: 'used', shield, facts, state: verdict.state };
      });
    },

    // ---- Rules -----------------------------------------------------------------------------------

    async rules(tenantId: string): Promise<{ overrides: unknown; updatedAt: Date } | null> {
      return db.quadRules.findUnique({ where: { tenantId }, select: { overrides: true, updatedAt: true } });
    },

    /**
     * Run an admin change and write it to the audit trail in the same transaction, once per key:
     * a repeat of the same change is a replay, the same key for a different change is a conflict.
     */
    async audited<T>(input: AuditInput, work: (tx: Tx) => Promise<T>): Promise<Audited<T>> {
      return db.$transaction(async (tx): Promise<Audited<T>> => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'command:' + input.tenantId + ':' + input.idempotencyKey})::bigint)`;
        const prior = await tx.moderationAction.findUnique({
          where: { tenantId_idempotencyKey: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey } },
          select: { actorUserId: true, actionType: true, targetRef: true, reason: true },
        });
        const same = prior && prior.actorUserId === input.actorUserId && prior.actionType === input.actionType && prior.targetRef === input.targetRef && prior.reason === input.reason;
        if (prior) return same ? { kind: 'replayed' } : { kind: 'conflict' };
        const value = await work(tx);
        await tx.moderationAction.create({
          data: { tenantId: input.tenantId, actorUserId: input.actorUserId, actionType: input.actionType, targetRef: input.targetRef, reason: input.reason, idempotencyKey: input.idempotencyKey },
        });
        return { kind: 'applied', value };
      });
    },

    /** Replace a tenant's overrides. Call inside `audited`. `next` sees what is stored now, under a row lock. */
    async saveRules(tx: Tx, tenantId: string, actorUserId: string, next: (current: unknown) => Record<string, unknown> | null): Promise<boolean> {
      await tx.$executeRaw`INSERT INTO quad_rules (tenant_id, overrides, updated_at) VALUES (${tenantId}, '{}'::jsonb, now()) ON CONFLICT (tenant_id) DO NOTHING`;
      const [row] = await tx.$queryRaw<Array<{ overrides: unknown }>>`SELECT overrides FROM quad_rules WHERE tenant_id = ${tenantId} FOR UPDATE`;
      const overrides = next(row?.overrides ?? {});
      if (!overrides) return false;
      await tx.quadRules.update({ where: { tenantId }, data: { overrides: overrides as Prisma.InputJsonObject, updatedBy: actorUserId } });
      return true;
    },

    // ---- Events ----------------------------------------------------------------------------------

    /** An admin's event. Null when another stored event already holds part of that time. Call inside `audited`. */
    async createEvent(tx: Tx, tenantId: string, canvasId: string, event: NewEvent): Promise<GameEventRow | null> {
      await lockCanvas(tx, canvasId);
      if ((await overlapping(tx, canvasId, event.announcedAt, event.endsAt)) > 0) return null;
      return insertEvent(tx, tenantId, canvasId, event, await dbNow(tx));
    },

    /** Cancel an event that has not ended. Call inside `audited`. */
    async cancelEvent(tx: Tx, canvasId: string, id: string): Promise<boolean> {
      const now = await dbNow(tx);
      const res = await tx.quadEvent.updateMany({ where: { id, canvasId, cancelledAt: null, endsAt: { gt: now } }, data: { cancelledAt: now } });
      return res.count === 1;
    },

    /** Give a Land Rush that has started its zone. Returns the events that got one just now. */
    async pickZones(canvasId: string, size: number, pick: (painted: ReadonlyMap<string, number>, eventId: string) => ZoneRow): Promise<GameEventRow[]> {
      return db.$transaction(async (tx) => {
        await lockCanvas(tx, canvasId);
        const now = await dbNow(tx);
        const due = await tx.quadEvent.findMany({ where: { canvasId, kind: 'land_rush', cancelledAt: null, zoneX: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { id: true } });
        const out: GameEventRow[] = [];
        for (const { id } of due) {
          const zone = pick(await paintedByZone(tx, canvasId, size), id);
          out.push(toEvent(await tx.quadEvent.update({ where: { id }, data: { zoneX: zone.x, zoneY: zone.y, zoneW: zone.w, zoneH: zone.h }, select: EVENT_SELECT })));
        }
        return out;
      });
    },

    async eventById(canvasId: string, id: string): Promise<GameEventRow | null> {
      const e = await db.quadEvent.findFirst({ where: { id, canvasId }, select: EVENT_SELECT });
      return e ? toEvent(e) : null;
    },

    /** Stored events, newest first, cancelled ones included: the admin's history. */
    async eventHistory(canvasId: string, limit: number): Promise<GameEventRow[]> {
      return (await db.quadEvent.findMany({ where: { canvasId }, orderBy: { startsAt: 'desc' }, take: limit, select: EVENT_SELECT })).map(toEvent);
    },

    /** Who took part in a stretch of time: placements made and distinct real players who made them (no load-test accounts). */
    async participation(canvasId: string, from: Date, to: Date): Promise<{ placements: number; players: number }> {
      const [row] = await db.$queryRaw<Array<{ placements: number; players: number }>>`
        SELECT count(*)::int AS placements, count(DISTINCT user_id) FILTER (WHERE ${realPlayer('user_id')})::int AS players FROM pixel_events
        WHERE canvas_id = ${canvasId} AND type = 'PixelPlaced' AND burst_of IS NULL AND created_at >= ${from} AND created_at < ${to}`;
      return { placements: Number(row?.placements ?? 0), players: Number(row?.players ?? 0) };
    },

    // ---- The director -----------------------------------------------------------------------------

    now: (): Promise<Date> => dbNow(db),

    /** What the director compares: placements in the 10 and the 60 full minutes before `minute`. */
    async activity(canvasId: string, minute: Date): Promise<{ last10: number; last60: number }> {
      const [row] = await db.$queryRaw<Array<{ last10: number; last60: number }>>`
        SELECT count(*) FILTER (WHERE created_at >= ${new Date(minute.getTime() - 10 * 60_000)})::int AS last10, count(*)::int AS last60 FROM pixel_events
        WHERE canvas_id = ${canvasId} AND type = 'PixelPlaced' AND burst_of IS NULL AND created_at >= ${new Date(minute.getTime() - 60 * 60_000)} AND created_at < ${minute}`;
      return { last10: Number(row?.last10 ?? 0), last60: Number(row?.last60 ?? 0) };
    },

    /** Director events started since the local day began, and the earliest the next may start. */
    async directorBudget(canvasId: string, dayStart: Date): Promise<{ firedToday: number; notBefore: Date | null }> {
      const [firedToday, last] = await Promise.all([
        db.quadEvent.count({ where: { canvasId, source: 'director', startsAt: { gte: dayStart } } }),
        db.quadEvent.findFirst({ where: { canvasId, source: 'director' }, orderBy: { startsAt: 'desc' }, select: { notBefore: true } }),
      ]);
      return { firedToday, notBefore: last?.notBefore ?? null };
    },

    /**
     * Store one minute's decision and, if it fires, the event, together. The row's primary key
     * (canvas, minute) is the lock: of several API nodes only the one whose insert lands has decided,
     * and the others get `null`. An event that would overlap another stored one is not started.
     */
    async decide(input: DecisionInput): Promise<{ event: GameEventRow | null } | null> {
      try {
        return await db.$transaction(async (tx) => {
          await lockCanvas(tx, input.canvasId);
          let event: GameEventRow | null = null;
          let reason = input.reason;
          if (input.event) {
            if ((await overlapping(tx, input.canvasId, input.event.announcedAt, input.event.endsAt)) > 0) reason = 'event_running';
            else event = await insertEvent(tx, input.tenantId, input.canvasId, input.event, await dbNow(tx));
          }
          await tx.quadDirectorDecision.create({
            data: { tenantId: input.tenantId, canvasId: input.canvasId, minute: input.minute, fired: event ? input.fired : null, reason, inputs: input.inputs as Prisma.InputJsonObject, eventId: event?.id ?? null },
          });
          return { event };
        });
      } catch (e) {
        if (isUniqueViolation(e)) return null; // another node decided this minute
        throw e;
      }
    },

    /** Forget decisions older than `before`: the record explains recent behaviour, it is not history. */
    async pruneDecisions(canvasId: string, before: Date): Promise<number> {
      return (await db.quadDirectorDecision.deleteMany({ where: { canvasId, minute: { lt: before } } })).count;
    },

    async decisions(canvasId: string, limit: number): Promise<DecisionRow[]> {
      return db.quadDirectorDecision.findMany({ where: { canvasId }, orderBy: { minute: 'desc' }, take: limit, select: { minute: true, fired: true, reason: true, inputs: true, eventId: true } });
    },

    /** Players who last spent a charge in a stretch of time: who a "battery full" text may be due for. */
    async refilling(canvasId: string, since: Date, limit: number): Promise<Array<{ userId: string } & PlayerStateRow>> {
      // ponytail: one scan of the players who placed recently, once a minute; index by due time if a canvas outgrows it.
      const rows = await db.quadPlayerState.findMany({ where: { canvasId, spentAt: { gte: since } }, take: limit, orderBy: { spentAt: 'asc' }, select: { userId: true, ...STATE_SELECT } });
      return rows.map((r) => ({ userId: r.userId, ...toState(r) }));
    },

    /** Unexpired Rally buffs among these players on this canvas. */
    async rallies(canvasId: string, userIds: readonly string[], now: Date): Promise<Map<string, Date>> {
      const rows = await db.gameBuff.findMany({ where: { userId: { in: [...userIds] }, gameId: 'quad', instanceId: canvasId, kind: 'rally', startsAt: { lte: now }, expiresAt: { gt: now } }, select: { userId: true, startsAt: true } });
      return new Map(rows.map((r) => [r.userId, r.startsAt]));
    },

    /** Everyone who has placed on a canvas: who an "event starting" text is offered to. */
    async players(canvasId: string, limit: number): Promise<string[]> {
      return (await db.quadPlayerState.findMany({ where: { canvasId }, take: limit, select: { userId: true } })).map((r) => r.userId);
    },

    /** When the season on this canvas ends (the Finale counts back from it). Null: no end set. Call inside `audited`. */
    async setCanvasEnd(tx: Tx, canvasId: string, endsAt: Date | null): Promise<void> {
      await tx.canvas.update({ where: { id: canvasId }, data: { endsAt } });
    },

    /** An active member of a university by username, for staff tools. */
    async memberByHandle(tenantId: string, handle: string): Promise<string | null> {
      const user = await db.user.findFirst({ where: { handleKey: handle.toLowerCase(), memberships: { some: { tenantId, status: 'active' } } }, select: { id: true } });
      return user?.id ?? null;
    },

    /**
     * Staff and tests only: write the Rally buff another part of the platform normally writes (the
     * game-referral reward). One per player per canvas; a repeat moves the expiry. Call inside `audited`.
     */
    async grantRally(tx: Tx, canvasId: string, userId: string, startsAt: Date, expiresAt: Date): Promise<void> {
      const sourceKey = `rally:quad:${canvasId}`;
      // Stamped by the database clock that reads it back, not this process's (the column default).
      await tx.gameBuff.upsert({
        where: { userId_sourceKey: { userId, sourceKey } },
        create: { userId, gameId: 'quad', instanceId: canvasId, kind: 'rally', value: 1, sourceKey, startsAt, expiresAt },
        update: { expiresAt },
      });
    },
  };
}

export type GameplayRepository = ReturnType<typeof createGameplayRepository>;
