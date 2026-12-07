// @quad/core — the event-log fold every public read of a canvas's past goes through (docs/REPLAY.md,
// REPLAY-INV-2/3). A PixelPlaced pushes onto its cell's stack; a PixelRolledBack pops the newest
// survivor. What is left per cell is the placements that were never moderated, oldest first, so a
// rolled-back placement never reappears, not even at a sequence before its rollback. The live
// projection, a moderator's rollback, point-in-time replay and a cell's public history all read this
// one fold, and docs/TESTING.md §5.1 checks it against an independent model.

/** One stored event as the fold needs it. Lifecycle events carry no cell and are skipped. */
export interface LoggedEvent {
  readonly type: string;
  readonly newColor: number | null;
}

export interface LoggedCellEvent extends LoggedEvent {
  readonly seq: number;
  readonly x: number | null;
  readonly y: number | null;
}

/** One cell's events in sequence order → the placements that survive moderation, oldest first. */
export function cellSurvivors<E extends LoggedEvent>(events: readonly E[]): Array<E & { readonly newColor: number }> {
  const stack: Array<E & { readonly newColor: number }> = [];
  for (const e of events) {
    if (e.type === 'PixelPlaced' && e.newColor !== null) stack.push(e as E & { readonly newColor: number });
    else if (e.type === 'PixelRolledBack') stack.pop();
  }
  return stack;
}

/** A whole canvas's log in sequence order → each painted cell's survivors, keyed `x,y`. */
export function foldLog<E extends LoggedCellEvent>(events: readonly E[]): Map<string, Array<E & { readonly newColor: number }>> {
  const byCell = new Map<string, E[]>();
  for (const e of events) {
    if (e.x === null || e.y === null) continue;
    const key = `${e.x},${e.y}`;
    const group = byCell.get(key);
    if (group) group.push(e);
    else byCell.set(key, [e]);
  }
  return new Map([...byCell].map(([key, group]) => [key, cellSurvivors(group)]));
}

export interface BoardCell {
  readonly x: number;
  readonly y: number;
  readonly color: number;
}

/** The canvas as of `seq`: each cell's newest survivor at or before it, row by row (y, then x). */
export function boardAt(survivors: ReadonlyMap<string, readonly LoggedCellEvent[]>, seq: number): BoardCell[] {
  const cells: BoardCell[] = [];
  for (const stack of survivors.values()) {
    let chosen: LoggedCellEvent | undefined;
    for (const p of stack) {
      if (p.seq <= seq) chosen = p;
      else break;
    }
    if (chosen && chosen.x !== null && chosen.y !== null && chosen.newColor !== null) cells.push({ x: chosen.x, y: chosen.y, color: chosen.newColor });
  }
  return cells.sort((a, b) => a.y - b.y || a.x - b.x);
}
