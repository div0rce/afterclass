// Types for socket-load.mjs, for the integration test that runs it.
export interface LoadReport {
  readonly target: string;
  readonly clients: number;
  readonly rate: number;
  readonly durationSec: number;
  readonly connect: { readonly subscribed: number; readonly successRate: number };
  readonly placements: { readonly sent: number; readonly accepted: number; readonly refused: Readonly<Record<string, number>> };
  readonly acks: { readonly samples: number; readonly p50ms: number | null; readonly p95ms: number | null; readonly p99ms: number | null };
  readonly deltas: { readonly samples: number; readonly missing: number; readonly p50ms: number | null; readonly p95ms: number | null; readonly p99ms: number | null };
  readonly errors: Readonly<Record<'signIn' | 'http5xx' | 'network' | 'socketError' | 'socketClosed', number>>;
  readonly serverErrors: number;
  readonly memory: { readonly rssBefore: number | null; readonly rssAfter: number | null };
}

export function refuseTarget(raw: string): string | null;
export function quantile(sorted: readonly number[], q: number): number | null;
export function runLoad(options: {
  target: string;
  clients?: number;
  rate?: number;
  durationSec?: number;
  secret?: string;
  prefix?: string;
  local?: boolean;
  metricsUrl?: string;
  log?: (line: string) => void;
}): Promise<LoadReport>;
