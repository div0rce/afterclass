// apps/web — the feed's stages, one a game (docs/FEED.md §7.17). A card borrows the one it needs when it comes
// near and the next card of that game takes it over, canvas and all: building one takes a phone a good part of
// a second, and a browser keeps only so many 3D canvases alive. When the last card lets go they are all put away.
import type { rounds } from '@quad/core';
import { openStage, type RoundStage, type StageLook, type Tells } from './round-stage';

/** A card that wants a stage. */
export interface Borrower {
  /** Where its canvas goes. */
  readonly host: HTMLElement;
  /** The card the reel rests on. It has the stage before any other. */
  readonly active: () => boolean;
  /** The round being played on this card takes what was done. */
  readonly act: (nums: readonly number[]) => boolean;
  readonly tells: Tells;
  /** The stage is here, or went to another card (null). */
  readonly onStage: (stage: RoundStage | null) => void;
  /** This device cannot draw it. */
  readonly onBlank: () => void;
}

interface Held {
  readonly canvas: HTMLCanvasElement;
  by: Borrower | null;
  /** Cards that came near while another had it, latest last. */
  readonly waiting: Borrower[];
  stage: RoundStage | null;
  blank: boolean;
}

/** How long the stages are kept after the last card let go: a look at another page and back. */
export const KEEP_MS = 4_000;

/** A 3D canvas gives its place back at once, and not whenever the browser gets round to it. */
function drop(canvas: HTMLCanvasElement): void {
  for (const kind of ['webgl2', 'webgl'] as const) {
    const gl = canvas.getContext(kind) as WebGL2RenderingContext | WebGLRenderingContext | null;
    if (gl) return void gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export class Pool {
  private readonly games = new Map<rounds.RoundGame, Held>();
  private readonly out = new Set<Borrower>();
  private away: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly open: typeof openStage = openStage) {}

  borrow(game: rounds.RoundGame, look: StageLook, who: Borrower): void {
    clearTimeout(this.away);
    this.out.add(who);
    let held = this.games.get(game);
    if (!held) {
      const canvas = document.createElement('canvas');
      canvas.className = 'rd-canvas';
      canvas.dataset['layout'] = 'free';
      held = { canvas, by: null, waiting: [], stage: null, blank: false };
      this.games.set(game, held);
      this.hand(held, who);
      void this.build(game, look, held);
      return;
    }
    if (held.by === who) return;
    if (held.blank) return who.onBlank();
    if (held.by && !who.active()) {
      if (!held.waiting.includes(who)) held.waiting.push(who);
      return;
    }
    this.hand(held, who);
  }

  giveBack(game: rounds.RoundGame, who: Borrower): void {
    this.out.delete(who);
    const held = this.games.get(game);
    if (held) {
      const at = held.waiting.indexOf(who);
      if (at >= 0) held.waiting.splice(at, 1);
      if (held.by === who) {
        held.by = null;
        held.canvas.remove();
        const next = held.waiting.pop();
        if (next) this.hand(held, next);
      }
    }
    if (this.out.size > 0) return;
    clearTimeout(this.away);
    this.away = setTimeout(() => this.clear(), KEEP_MS);
  }

  /** Put every stage away. */
  clear(): void {
    for (const { canvas, stage } of this.games.values()) {
      stage?.dispose();
      if (stage) drop(canvas);
      canvas.remove();
    }
    this.games.clear();
  }

  private hand(held: Held, who: Borrower): void {
    const had = held.by;
    held.by = who;
    who.host.append(held.canvas);
    if (had && had !== who) {
      had.onStage(null);
      // It is still near, so it is next in line when this one leaves.
      if (this.out.has(had)) held.waiting.push(had);
    }
    if (held.stage) {
      held.stage.fresh();
      who.onStage(held.stage);
    }
  }

  private async build(game: rounds.RoundGame, look: StageLook, held: Held): Promise<void> {
    try {
      const stage = await this.open(game, { canvas: held.canvas, look, tells: () => held.by?.tells ?? null, act: (nums) => held.by?.act(nums) ?? false });
      if (this.games.get(game) !== held) {
        stage.dispose();
        drop(held.canvas);
        return;
      }
      held.stage = stage;
      held.by?.onStage(stage);
    } catch {
      // No 3D here, or the drawing did not load: the card keeps the game's cover and leads to its page.
      held.blank = true;
      held.canvas.remove();
      held.by?.onBlank();
      for (const who of held.waiting) who.onBlank();
      held.waiting.length = 0;
    }
  }
}

export const pool = new Pool();
