// Types for replay-db.mjs, for the integration test that runs it.
export interface CanvasReplay {
  readonly canvasId: string;
  readonly events: number;
  readonly cells: number;
  readonly divergences: number;
  readonly examples: readonly unknown[];
}

export interface ReplayReport {
  readonly canvases: readonly CanvasReplay[];
  readonly events: number;
  readonly divergences: number;
}

export function replayCheck(options: { databaseUrl: string; canvasId?: string }): Promise<ReplayReport>;
