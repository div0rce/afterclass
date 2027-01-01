// @quad/db — party rooms (docs/PARTY.md §5). A room's members are rows; everything else about it
// (who hosts, who was removed, the game being played) is the room's `state`. Every change runs in one
// transaction under the room's row lock (`mutate`), so two commands for one room never interleave,
// and each one raises `seq`, which is how a page tells a newer picture of the room from an older one.
//
// ponytail: one lock per room serializes its commands. A room holds at most twelve players and a
// command is a few milliseconds.
import { party } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Db, Tx } from './shared.js';

export interface PartyRoomRow {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly seq: number;
  readonly state: party.RoomState;
  /** Handle of every member, by user id. */
  readonly handles: ReadonlyMap<string, string>;
  readonly closedAt: Date | null;
}

/** What one locked step asks to be written. */
export interface PartyStep<T> {
  /** The room after the step. Absent: nothing changed, nothing is written. */
  readonly state?: party.RoomState;
  /** The next moment a tick is due, when `state` is given. */
  readonly deadline?: number | null;
  readonly closed?: boolean;
  readonly result: T;
}

export interface PartyRepository {
  create(input: { tenantId: string; hostId: string; now: Date; random: () => number }): Promise<{ id: string; code: string } | null>;
  byCode(tenantId: string, code: string): Promise<PartyRoomRow | null>;
  get(id: string): Promise<PartyRoomRow | null>;
  /** Null when there is no open room, and, with `joining`, when a block stands between that player and anyone in it. */
  mutate<T>(id: string, now: Date, step: (room: PartyRoomRow) => PartyStep<T>, joining?: string): Promise<{ result: T; room: PartyRoomRow } | null>;
  due(now: Date): Promise<string[]>;
  closeIdle(before: Date, now: Date): Promise<string[]>;
  purge(before: Date): Promise<number>;
  mine(userId: string): Promise<Array<{ code: string; host: string; members: number }>>;
}

type Stored = Omit<party.RoomState, 'members'>;
const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
const stored = (s: party.RoomState): Stored => ({ hostId: s.hostId, barred: s.barred, game: s.game, last: s.last, played: s.played });

const SELECT = {
  id: true, tenantId: true, code: true, seq: true, state: true, closedAt: true,
  members: { select: { userId: true, joinedAt: true, user: { select: { publicHandle: true } } }, orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }] },
} satisfies Prisma.PartyRoomSelect;

function toRow(r: Prisma.PartyRoomGetPayload<{ select: typeof SELECT }>): PartyRoomRow {
  const s = r.state as unknown as Partial<Stored>;
  return {
    id: r.id,
    tenantId: r.tenantId,
    code: r.code,
    seq: r.seq,
    closedAt: r.closedAt,
    handles: new Map(r.members.map((m) => [m.userId, m.user.publicHandle ?? ''])),
    state: {
      hostId: s.hostId ?? '',
      barred: s.barred ?? [],
      game: s.game ?? null,
      last: s.last ?? null,
      played: s.played ?? 0,
      members: r.members.map((m) => ({ userId: m.userId, joinedAt: m.joinedAt.getTime() })),
    },
  };
}

/** Codes tried before giving up: with a few thousand open rooms out of 160,000 codes, one try nearly always lands. */
const CODE_TRIES = 8;

export function partyRooms(db: Db): PartyRepository {
  /** Open a room with `hostId` in it. Null when no free code was found. */
  async function create(input: { tenantId: string; hostId: string; now: Date; random: () => number }): Promise<{ id: string; code: string } | null> {
    const state = party.open(input.hostId, input.now.getTime());
    for (let i = 0; i < CODE_TRIES; i += 1) {
      const code = party.makeCode(input.random);
      try {
        const row = await db.partyRoom.create({
          data: {
            tenantId: input.tenantId, code, state: json(stored(state)), createdAt: input.now, touchedAt: input.now,
            members: { create: { userId: input.hostId, joinedAt: input.now } },
          },
          select: { id: true },
        });
        return { id: row.id, code };
      } catch (err) {
        // The code is held by another open room: try the next one.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
    }
    return null;
  }

  /** The open room with this code on this campus. */
  async function byCode(tenantId: string, code: string): Promise<PartyRoomRow | null> {
    const r = await db.partyRoom.findFirst({ where: { tenantId, code, closedAt: null }, select: SELECT });
    return r ? toRow(r) : null;
  }

  async function get(id: string): Promise<PartyRoomRow | null> {
    const r = await db.partyRoom.findUnique({ where: { id }, select: SELECT });
    return r ? toRow(r) : null;
  }

  /**
   * Run `step` on the room with its row locked, then write what it returns. Null when there is no such
   * open room. The room handed back is the one after the write.
   */
  async function mutate<T>(id: string, now: Date, step: (room: PartyRoomRow) => PartyStep<T>, joining?: string): Promise<{ result: T; room: PartyRoomRow } | null> {
    return db.$transaction(
      async (tx) => {
        const found = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM party_rooms WHERE id = ${id} AND closed_at IS NULL FOR UPDATE`;
        if (!found[0]) return null;
        const before = toRow(await tx.partyRoom.findUniqueOrThrow({ where: { id }, select: SELECT }));
        // Under the lock: two players who come in at the same moment are each checked against the other.
        const others = before.state.members.map((m) => m.userId);
        if (joining !== undefined && !others.includes(joining) && (await blockedAny(tx, joining, others))) return null;
        const out = step(before);
        if (!out.state && !out.closed) return { result: out.result, room: before };
        await write(tx, before, out.state ?? before.state, out.deadline ?? null, out.closed === true, now);
        return { result: out.result, room: toRow(await tx.partyRoom.findUniqueOrThrow({ where: { id }, select: SELECT })) };
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
  }

  async function write(tx: Tx, before: PartyRoomRow, state: party.RoomState, deadline: number | null, closed: boolean, now: Date): Promise<void> {
    const was = new Set(before.state.members.map((m) => m.userId));
    const is = new Set(state.members.map((m) => m.userId));
    const gone = [...was].filter((u) => !is.has(u));
    if (gone.length) await tx.partyMember.deleteMany({ where: { roomId: before.id, userId: { in: gone } } });
    const added = state.members.filter((m) => !was.has(m.userId));
    if (added.length) await tx.partyMember.createMany({ data: added.map((m) => ({ roomId: before.id, userId: m.userId, joinedAt: new Date(m.joinedAt) })), skipDuplicates: true });
    await tx.partyRoom.update({
      where: { id: before.id },
      data: {
        state: json(stored(state)),
        seq: { increment: 1 },
        deadlineAt: closed || deadline === null ? null : new Date(deadline),
        touchedAt: now,
        ...(closed ? { closedAt: now } : {}),
      },
    });
  }

  /** Open rooms with a deadline at or before `now`: what the sweep ticks. */
  async function due(now: Date): Promise<string[]> {
    return (await db.partyRoom.findMany({ where: { closedAt: null, deadlineAt: { lte: now } }, select: { id: true }, orderBy: { deadlineAt: 'asc' }, take: 200 })).map((r) => r.id);
  }

  /** Close every open room nobody has touched since `before`. Returns the rooms closed. */
  async function closeIdle(before: Date, now: Date): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      UPDATE party_rooms SET closed_at = ${now}, deadline_at = NULL
      WHERE closed_at IS NULL AND touched_at < ${before}
      RETURNING id`;
    return rows.map((r) => r.id);
  }

  /** Delete every room that closed before `before`, and with it who sat there. Returns how many. */
  async function purge(before: Date): Promise<number> {
    return (await db.partyRoom.deleteMany({ where: { closedAt: { lt: before } } })).count;
  }

  /** The open rooms a player is in, newest first. */
  async function mine(userId: string): Promise<Array<{ code: string; host: string; members: number }>> {
    const rows = await db.partyRoom.findMany({ where: { closedAt: null, members: { some: { userId } } }, select: SELECT, orderBy: { createdAt: 'desc' }, take: 5 });
    return rows.map(toRow).map((r) => ({ code: r.code, host: r.handles.get(r.state.hostId) ?? '', members: r.state.members.length }));
  }

  /** True when a block stands, either way, between `userId` and any of `others`. */
  async function blockedAny(tx: Tx, userId: string, others: readonly string[]): Promise<boolean> {
    if (others.length === 0) return false;
    const list = [...others];
    return (await tx.block.count({ where: { OR: [{ blockerUserId: userId, blockedUserId: { in: list } }, { blockedUserId: userId, blockerUserId: { in: list } }] } })) > 0;
  }

  return { create, byCode, get, mutate, due, closeIdle, purge, mine };
}
