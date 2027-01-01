// @quad/core — the room (docs/ROOM.md): a dorm room a player furnishes with what they own. Pure: the
// room's grid, where a piece may stand, the sky over the campus at a moment (`sky.ts`), who
// may come in, how a loan is paid down, and the types the API sends.
//
// The room is drawn corner-on (2.5D): a floor of tiles 8 across and 5 deep seen as a diamond, and two
// walls 3 tiles high meeting at the back. A piece on the floor takes the tiles of its footprint,
// across and deep, facing one of four ways; a piece on the long wall takes its whole rectangle, in
// tiles of 16 art cells. Both are put on quarters of a tile.
import type { ItemArt, ItemKind, PatternArt, PixelArt, PixelView } from '../art/index.js';
import type { PlayerCard } from '../platform/index.js';
import type { Hall } from '../hall/index.js';
import type { Sky } from './sky.js';

/** Art cells to a tile. */
export const TILE = 16;
export const COLS = 8;
export const WALL_ROWS = 3;
export const FLOOR_ROWS = 5;
/** Rows of floor the desk nook adds at the front of the room. */
export const NOOK_ROWS = 2;
/** Pins the corkboard holds. */
export const BOARD_SLOTS = 6;
/**
 * Steps to a tile: a piece stands, or hangs, on quarters of one. A quarter is four art cells, so a step
 * lands on whole cells of the drawing; halves are there, so a piece can be centered between two tiles
 * or under something an odd number of tiles wide; and a piece two tiles long turns about its own
 * middle onto the same steps.
 */
export const STEPS = 4;
export const STEP = 1 / STEPS;

/**
 * Which way a piece of furniture faces: quarter turns from how it is drawn in the shop, counter-clockwise
 * seen from above, so the first turn brings its front round to the room's other open side.
 */
export type Turn = 0 | 1 | 2 | 3;
export const TURNS: readonly Turn[] = [0, 1, 2, 3];
export const isTurn = (value: unknown): value is Turn => value === 0 || value === 1 || value === 2 || value === 3;
/** The way a piece faces after `by` more quarter turns. */
export const nextTurn = (turn: Turn, by = 1): Turn => ((((turn + by) % 4) + 4) % 4) as Turn;

/** Where a piece can be: the floor, the long wall, the loft (a deck along the short wall, over the floor) or a slot of the corkboard. */
export type Surface = 'floor' | 'wall' | 'loft' | 'board';
export const SURFACES: readonly Surface[] = ['floor', 'wall', 'loft', 'board'];

/** What a room can grow by. Each is a loan paid from play (§6), taken in this order. */
export type Expansion = 'loft' | 'nook';
export const EXPANSIONS: readonly Expansion[] = ['loft', 'nook'];

/** Which expansions a room has. */
export interface Layout {
  readonly loft: boolean;
  readonly nook: boolean;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** What is built into the wall, in wall tiles: nothing hangs over either. */
export const WINDOW: Rect = { x: 5, y: 0, w: 2, h: 2 };
export const BOARD: Rect = { x: 1, y: 0, w: 2, h: 2 };

export const floorRows = (layout: Layout): number => FLOOR_ROWS + (layout.nook ? NOOK_ROWS : 0);

/** The floor tiles the loft's deck stands over, along the short wall, and so the deck's own grid: 2 across and 5 deep. */
export const LOFT: Rect = { x: 0, y: 0, w: 2, h: 5 };

/** Whether a piece on the floor stands under the loft's deck: the deck is drawn over it unless the page looks under (§2). */
export function underLoft(layout: Layout, standing: Pick<Standing, 'surface' | 'x' | 'y' | 'w' | 'h'>): boolean {
  return layout.loft && standing.surface === 'floor' && overlap(standing, LOFT);
}

/** The grid of a surface: how many tiles across (`w`) and deep or high (`h`). */
export function gridOf(surface: Surface, layout: Layout): { readonly w: number; readonly h: number } {
  if (surface === 'wall') return { w: COLS, h: WALL_ROWS };
  if (surface === 'floor') return { w: COLS, h: floorRows(layout) };
  if (surface === 'loft') return { w: LOFT.w, h: LOFT.h };
  return { w: BOARD_SLOTS, h: 1 };
}

/** Whether a piece can be turned: furniture whose drawing carries its other three sides. */
export function canTurn(art: ItemArt): boolean {
  return art.type === 'pixels' && art.foot !== undefined && art.turns !== undefined;
}

/** A piece's drawing facing `turn`: the one it is sold with, or one of its other three sides. A piece that cannot turn has one. */
export function viewOf(art: PixelArt, turn: Turn = 0): Pick<PixelView, 'palette' | 'rows' | 'shadow' | 'light'> {
  return (turn !== 0 && art.turns?.[turn - 1]) || art;
}

/** How big a drawing is in the room, in cells of the room: a finer one packs more of its own into each. */
export function sizeOf(art: PixelArt, turn: Turn = 0): { readonly w: number; readonly h: number } {
  const { rows } = viewOf(art, turn);
  const fine = art.fine ?? 1;
  return { w: (rows[0]?.length ?? 1) / fine, h: rows.length / fine };
}

/**
 * The tiles a piece takes: furniture by the footprint its drawing names, across and deep changing
 * places on a quarter or three-quarter turn; a wall piece by its drawing's size.
 */
export function footprint(art: ItemArt, turn: Turn = 0): { readonly w: number; readonly h: number } {
  if (art.type !== 'pixels') return { w: 1, h: 1 };
  if (art.foot) return turn % 2 === 1 && canTurn(art) ? { w: art.foot[1], h: art.foot[0] } : { w: art.foot[0], h: art.foot[1] };
  const { w, h } = sizeOf(art);
  return { w: Math.max(1, Math.ceil(w / TILE)), h: Math.max(1, Math.ceil(h / TILE)) };
}

export function surfacesFor(kind: ItemKind): readonly Surface[] {
  if (kind === 'furniture') return ['floor', 'loft'];
  if (kind === 'wall') return ['wall'];
  if (kind === 'collectible') return ['board'];
  return [];
}

/**
 * Where a piece is: its surface and the back corner of what it takes there (on the wall, the top left
 * one), in quarters of a tile (`STEPS`). A slot of the corkboard is a whole number.
 */
export interface Spot {
  readonly surface: Surface;
  readonly x: number;
  readonly y: number;
  /** Which way a piece of furniture faces. Left out, it faces as it is sold. */
  readonly turn?: Turn;
}

/** A piece where it stands: its spot, which way it faces, and its size in tiles facing that way. */
export interface Standing extends Spot {
  readonly itemId: string;
  readonly turn: Turn;
  readonly w: number;
  readonly h: number;
}

/**
 * A piece as it would stand facing `turn`: its kind and the tiles it then takes. Null when it cannot
 * face that way: only furniture drawn from all four sides turns.
 */
export function pieceAt(item: { readonly kind: ItemKind; readonly art: ItemArt }, turn: Turn = 0): { readonly kind: ItemKind; readonly w: number; readonly h: number } | null {
  if (turn !== 0 && (item.kind !== 'furniture' || !canTurn(item.art))) return null;
  return { kind: item.kind, ...footprint(item.art, turn) };
}

/** Whether a coordinate is one a piece can be put on there: a quarter of a tile, or a whole slot of the corkboard. */
export function onGrid(surface: Surface, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  return Number.isInteger(surface === 'board' ? value : value * STEPS);
}

/** The nearest step to a point of the floor or the wall, in tiles. */
export const snap = (value: number): number => Math.round(value * STEPS) / STEPS;

function overlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The tiles a piece holds on its surface: its whole footprint, or one slot of the corkboard. */
function held(surface: Surface, spot: { x: number; y: number }, size: { w: number; h: number }): Rect {
  if (surface === 'board') return { ...spot, w: 1, h: 1 };
  return { ...spot, ...size };
}

export type SpotProblem = 'kind' | 'locked' | 'bounds' | 'taken';

/**
 * Why a piece cannot stand at a spot, or null when it can. `others` is everything else in the room
 * (never the piece itself, so a piece can be moved onto part of its own old spot).
 */
export function spotProblem(layout: Layout, others: readonly Standing[], piece: { readonly kind: ItemKind; readonly w: number; readonly h: number }, spot: Spot): SpotProblem | null {
  if (!surfacesFor(piece.kind).includes(spot.surface)) return 'kind';
  if (spot.surface === 'loft' && !layout.loft) return 'locked';
  if (!onGrid(spot.surface, spot.x) || !onGrid(spot.surface, spot.y)) return 'bounds';
  if (spot.turn !== undefined && (!isTurn(spot.turn) || (spot.turn !== 0 && piece.kind !== 'furniture'))) return 'kind';
  const mine = held(spot.surface, spot, piece);
  const room: Rect = { x: 0, y: 0, ...gridOf(spot.surface, layout) };
  if (mine.x < room.x || mine.y < room.y || mine.x + mine.w > room.w || mine.y + mine.h > room.h) return 'bounds';
  if (spot.surface === 'wall' && (overlap(mine, WINDOW) || overlap(mine, BOARD))) return 'taken';
  for (const other of others) {
    if (other.surface === spot.surface && overlap(mine, held(other.surface, other, other))) return 'taken';
  }
  return null;
}

/** The first free spot for a piece, reading each surface left to right, back to front. Null when the room is full. */
export function firstFree(layout: Layout, others: readonly Standing[], piece: { readonly kind: ItemKind; readonly w: number; readonly h: number }): Spot | null {
  for (const surface of surfacesFor(piece.kind)) {
    const { w: cols, h: rows } = gridOf(surface, layout);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (spotProblem(layout, others, piece, { surface, x, y }) === null) return { surface, x, y };
      }
    }
  }
  return null;
}

/**
 * Where a piece ends up when it is turned where it stands: about the middle of what it takes, so a
 * bed turns on the spot instead of swinging round its corner. `size` is what it takes facing the new way.
 */
export function turnedSpot(standing: Pick<Standing, 'surface' | 'x' | 'y' | 'w' | 'h'>, turn: Turn, size: { readonly w: number; readonly h: number }): Spot {
  return { surface: standing.surface, x: snap(standing.x + (standing.w - size.w) / 2), y: snap(standing.y + (standing.h - size.h) / 2), turn };
}

/**
 * The spot nearest to `want` where the piece can stand, on the same surface and facing the same way,
 * no further than `reach` tiles off along either side: `want` itself when it is free. A piece turned
 * against a wall, or let go a step into another, slides to where it fits instead of being refused.
 * Null when nothing that near is free.
 */
export function nearestFit(layout: Layout, others: readonly Standing[], piece: { readonly kind: ItemKind; readonly w: number; readonly h: number }, want: Spot, reach = 1): Spot | null {
  if (want.surface === 'board') return spotProblem(layout, others, piece, want) === null ? want : null;
  const grid = gridOf(want.surface, layout);
  // Inside the room first: a piece dragged past a wall stops at it.
  const home = { x: Math.min(Math.max(0, grid.w - piece.w), Math.max(0, snap(want.x))), y: Math.min(Math.max(0, grid.h - piece.h), Math.max(0, snap(want.y))) };
  let best: Spot | null = null;
  let least = Infinity;
  const span = Math.round(reach * STEPS);
  for (let dy = -span; dy <= span; dy++) {
    for (let dx = -span; dx <= span; dx++) {
      const x = home.x + dx * STEP;
      const y = home.y + dy * STEP;
      const far = (x - want.x) ** 2 + (y - want.y) ** 2;
      if (far >= least) continue;
      const spot: Spot = { surface: want.surface, x, y, ...(want.turn !== undefined ? { turn: want.turn } : {}) };
      if (spotProblem(layout, others, piece, spot) !== null) continue;
      best = spot;
      least = far;
    }
  }
  return best;
}

// ---- The sky: the real season, hour and weather where the campus is ------------------------------

export * from './sky.js';

/** Every hall of a campus: where a player picks theirs from. */
export interface HallsResponse {
  readonly halls: readonly Hall[];
}

// ---- Visits and stamps ------------------------------------------------------------------------------

/** Who may come in: friends (the default), anyone on campus, or nobody. */
export type Entry = 'friends' | 'campus' | 'nobody';
export const ENTRIES: readonly Entry[] = ['friends', 'campus', 'nobody'];
export const DEFAULT_ENTRY: Entry = 'friends';

/** Whether a visitor may come in. The owner always may; a block is checked before this is asked. */
export function mayEnter(entry: Entry, relation: 'self' | 'friend' | 'other'): boolean {
  return relation === 'self' || entry === 'campus' || (entry === 'friends' && relation === 'friend');
}

/** The stamps a visitor can leave: a fixed set of marks, no words. */
export const STAMPS = ['star', 'heart', 'bolt', 'crown', 'flame', 'snow'] as const;
export type StampId = (typeof STAMPS)[number];
export const isStamp = (value: unknown): value is StampId => typeof value === 'string' && (STAMPS as readonly string[]).includes(value);

// ---- The building: a floor for each friend (§2a) ----------------------------------------------------

/** The floors of a player's building that hold a friend's room: the 24 under their own. */
export const FLOORS = 24;

/**
 * Storeys between a player's room and their highest friend: the hallway, where the rest of Afterclass
 * opens from (§13). A friend on the plan's floor `n` is drawn `n + HALLWAY` storeys under the room.
 */
export const HALLWAY = 1;

/**
 * Who has which floor of a building after a look at who is there now. A friend who has a floor keeps
 * it. One who is no longer a friend gives theirs up. A newcomer takes the highest floor that is free
 * (floor 1 is the one under the player's own), in the order given, until the building is full. Nobody
 * who stays is ever moved, so a room is found where it was the day before.
 */
export function floorPlan(
  held: ReadonlyMap<string, number>,
  friends: ReadonlySet<string>,
  newcomers: readonly string[],
  floors: number = FLOORS,
): { readonly floors: Map<string, number>; readonly gone: string[]; readonly given: Map<string, number> } {
  const out = new Map<string, number>();
  const gone: string[] = [];
  const taken = new Set<number>();
  for (const [who, floor] of held) {
    // A floor two friends were both given cannot be drawn: the later one gives it up and is placed again.
    if (!friends.has(who) || floor < 1 || floor > floors || taken.has(floor)) {
      gone.push(who);
      continue;
    }
    out.set(who, floor);
    taken.add(floor);
  }
  const given = new Map<string, number>();
  let next = 1;
  for (const who of newcomers) {
    if (out.has(who) || !friends.has(who)) continue;
    while (taken.has(next)) next++;
    if (next > floors) break;
    out.set(who, next);
    given.set(who, next);
    taken.add(next);
  }
  return { floors: out, gone, given };
}

// ---- Loans ------------------------------------------------------------------------------------------

/** The part of every ticket earned by playing that goes to an open loan. */
export const LOAN_SHARE = 0.5;

/** The ledger entry a loan payment is written as. */
export const LOAN_KIND = 'room.loan';

/**
 * The ledger kinds that are tickets earned by playing. Only these pay a loan: bought tickets, gifts
 * and sales never touch it, so a bigger room always means more play.
 */
export const PLAY_KINDS: readonly string[] = ['quad.place', 'quad.first_of_day', 'daily.play', 'daily.score', 'streak.daily', 'streak.comeback'];

/** What an entry of `delta` tickets pays toward a loan with `owed` left. */
export function loanPayment(delta: number, owed: number): number {
  if (delta <= 0 || owed <= 0) return 0;
  return Math.min(owed, Math.floor(delta * LOAN_SHARE));
}

/** The expansion a room can take next, or null when it has both. */
export function nextExpansion(layout: Layout): Expansion | null {
  return EXPANSIONS.find((e) => !layout[e]) ?? null;
}

// ---- What the API sends -----------------------------------------------------------------------------

/**
 * A campus party: a few days, once a month, when every player who opens their room is handed the same
 * free piece, and the party's other pieces are on the shelves. Nothing to win and nothing to miss by
 * a minute: the days are whole campus days, and the favor is given on any of them.
 */
export interface Party {
  /** Stable: the year and month, `2027-02`. A favor is given once per party. */
  readonly id: string;
  readonly name: string;
  /** First and last campus day, `YYYY-MM-DD`, both inside. */
  readonly from: string;
  readonly until: string;
  /** The item every player gets. */
  readonly favor: string;
}

export const PARTIES: readonly Party[] = [{ id: '2027-02', name: 'Snow Day', from: '2027-02-12', until: '2027-02-14', favor: 'fur_party_snowman' }];

/** The party running on a campus day, or null. */
export function partyOn(day: string, parties: readonly Party[] = PARTIES): Party | null {
  return parties.find((p) => day >= p.from && day <= p.until) ?? null;
}

/**
 * The day a term's room is kept: the last day of classes, when the room is saved as it stands under
 * the term's name. A term not listed is kept on its own last day.
 */
export const KEEP_DAYS: Readonly<Record<string, string>> = { S27: '2027-05-03' };

/** The day the room of a term (`label`, last campus day `lastDay`) is kept. */
export function keepDay(label: string, lastDay: string): string {
  return KEEP_DAYS[label] ?? lastDay;
}

/** A room as a picture: its shape, its floor and walls, and each piece standing with its drawing. Nothing in it can be moved. */
export interface RoomPicture {
  readonly layout: Layout;
  readonly floor: PatternArt | null;
  readonly wallpaper: PatternArt | null;
  readonly standing: readonly Standing[];
  /** The pieces standing, by id, with their drawings as they were. */
  readonly items: ReadonlyArray<Pick<RoomItem, 'id' | 'kind' | 'name' | 'rarity' | 'art' | 'w' | 'h'>>;
}

/**
 * A room as it stood on the day it was kept: what a later term can still look at. Its wall is kept
 * beside it as rows by visitor, not in the picture, so a stamp goes with its visitor's account.
 */
export type KeptRoom = RoomPicture;

/** A stamp on a kept room's wall, by who left it. Names are looked up when the room is shown, never stored. */
export interface KeptStamp {
  readonly stamp: StampId;
  readonly day: string;
  readonly userId: string;
}

/** The Monday that begins the week a campus day is in, `YYYY-MM-DD`. A room of the week holds from one to the next. */
export function weekOf(day: string): string {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
  return at.toISOString().slice(0, 10);
}

/** A room needs this many pieces standing before it can be the room of the week: a bare room is no showpiece. */
export const WEEK_MIN_PIECES = 6;

/** How an item came to its owner. */
export type How = 'purchase' | 'reward' | 'grant' | 'creator' | 'drop' | 'starter' | 'party';

/** A piece the owner holds, with where it came from. */
export interface RoomItem {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly rarity: string;
  readonly art: ItemArt;
  /** Its size in tiles. */
  readonly w: number;
  readonly h: number;
  /** The campus day it was got, `YYYY-MM-DD`. Sent to the owner only, as are `how` and `from`. */
  readonly got?: string;
  readonly how?: How;
  /** For a drop: its name and where it was. */
  readonly from?: { readonly name: string; readonly place: string };
}

/**
 * Something the shop has that a room can hold and the player does not have yet (GET /api/v1/room/shop):
 * drawn from all four sides, so it is tried where it would stand before it is bought (§5a).
 */
export interface ForSale extends Pick<RoomItem, 'id' | 'kind' | 'name' | 'rarity' | 'art' | 'w' | 'h'> {
  /** Tickets. 0 is free. The purchase is charged at the shop's own price, which this one is checked against. */
  readonly price: number;
  /** A limited item: how many are left to buy. */
  readonly left?: number;
  /** A seasonal item: when it leaves the shop. */
  readonly until?: string;
}

export interface RoomShopResponse {
  readonly items: readonly ForSale[];
}

export interface RoomStamp {
  readonly stamp: StampId;
  /** The campus day it was left. */
  readonly day: string;
  readonly by: PlayerCard;
}

/**
 * A friend whose room the viewer may enter, for the building round the room: who, the floor of the
 * viewer's building their room is on (1 is the hallway under the viewer's own, so a friend's is 2 or more), and whether they played today.
 */
export interface RoomNeighbor {
  readonly card: PlayerCard;
  readonly floor: number;
  readonly lit: boolean;
}

/**
 * The viewer's own building, sent with a room that is in it (§2a) so the page can draw the room on its
 * floor and not in place of the viewer's: the floor, the viewer's own room at the top as it stands,
 * and their neighbors. Everything in it is the viewer's own to see.
 */
export interface RoomBuilding {
  /** The floor this room is on, counted down from the viewer's own. */
  readonly floor: number;
  /** The viewer, who stands in the room at the top. */
  readonly me: PlayerCard;
  /** The viewer's room as it stands now. Null when they have not moved in. */
  readonly home: RoomPicture | null;
  /** Every friend with a floor, this room's owner among them. */
  readonly neighbors: readonly RoomNeighbor[];
}

export interface RoomLoan {
  readonly expansion: Expansion;
  readonly amount: number;
  readonly paid: number;
}

/** A room as the page shows it. */
export interface RoomView {
  readonly closed?: undefined;
  readonly owner: PlayerCard;
  /** The owner's Instagram username, no `@`: only when they gave one and said they are 18 or over. */
  readonly instagram?: string;
  readonly mine: boolean;
  /** The term the room is from, as a name: "Spring 2027". */
  readonly term: string;
  readonly layout: Layout;
  readonly sky: Sky;
  readonly floor: PatternArt | null;
  readonly wallpaper: PatternArt | null;
  /** Everything standing in the room. */
  readonly standing: readonly Standing[];
  /** The pieces by id: those standing, and for the owner everything they could place or lay. */
  readonly items: readonly RoomItem[];
  readonly stamps: readonly RoomStamp[];
  /** A visitor's own stamp here, or null when they have not left one. Absent for the owner, and for staff looking into a room they were not let into: they cannot stamp. */
  readonly myStamp?: StampId | null;
  /** Set on a kept room: the day it was saved. Such a view is a picture, and nothing in it answers a tap but a look. */
  readonly keptOn?: string;
  /** Set on a friend's room that has a floor in the viewer's building: where it is, and the building round it. */
  readonly building?: RoomBuilding;
  /** The real hall the building is drawn as (§2b): the owner's, when they said where they live and the viewer may know it, or else the viewer's own. Absent: the made-up building. */
  readonly hall?: Hall;
  /** The owner's side of the room. */
  readonly own?: {
    readonly entry: Entry;
    /** Where the owner said they live: a hall's id, `none` when they would rather not say, null when they have not been asked. */
    readonly hall: string | null;
    /** Who the hall is drawn for besides the owner: friends, or nobody until the owner has said they are 18 or over. */
    readonly hallSeenBy: 'friends' | 'me';
    readonly floorId: string | null;
    readonly wallpaperId: string | null;
    /** The loan being paid, if one is open. */
    readonly loan: RoomLoan | null;
    /** The next expansion and what it costs, when no loan is open and one is left. */
    readonly next: { readonly expansion: Expansion; readonly amount: number } | null;
    /** Who has been in, newest first. */
    readonly visitors: ReadonlyArray<{ readonly card: PlayerCard; readonly day: string }>;
    /** Friends whose rooms are open to the owner, each on its floor of the building, highest first. */
    readonly neighbors: readonly RoomNeighbor[];
    /** Whether this room can be picked for room of the week (§9b): every room can, unless its owner is one who is not shown. */
    readonly weekly: boolean;
    /** This week's room of the week on the owner's campus, when there is one they may see. `mine` when it is theirs. */
    readonly week?: { readonly card: PlayerCard; readonly mine: boolean };
    /** The rooms kept at the end of earlier terms, newest first (§9c). */
    readonly kept: ReadonlyArray<{ readonly term: string; readonly name: string; readonly day: string }>;
    /** What of the hallway's doors stand on this campus (§13), and the friend requests waiting behind the stairwell door. */
    readonly doors: { readonly whatsOn: boolean; readonly home: boolean; readonly requests: number };
    /** The party on today, its last day, and its favor: `given` when this very answer handed it over. */
    readonly party?: { readonly name: string; readonly until: string; readonly favor: { readonly id: string; readonly name: string; readonly given: boolean } };
  };
}

/** GET /api/v1/rooms/:handle/picture: a room to look at on a profile, in the hall it is drawn as. */
export interface RoomShot {
  readonly room: RoomPicture;
  readonly sky: Sky;
  readonly hall?: Hall;
}

/**
 * A room the viewer may not enter: who it belongs to and how it is kept (`empty` when its owner has
 * not moved in yet). Nothing of the room itself.
 */
export interface RoomClosed {
  readonly closed: Entry | 'empty';
  readonly owner: PlayerCard;
}

export type RoomResponse = RoomView | RoomClosed;

export interface PlaceCommand {
  readonly surface: Surface;
  readonly x: number;
  readonly y: number;
}
