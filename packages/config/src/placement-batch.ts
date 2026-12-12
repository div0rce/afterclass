// @quad/config — placement group commit (docs/PERFORMANCE.md §21c, ADR-0019): whether placements on
// one canvas are committed together, and the window, size and queue bounds. Pure over an explicit
// env record. A value that is set but invalid fails boot with the variable's name, so a typo can
// never run silently on the defaults.

export interface PlacementBatchConfig {
  readonly enabled: boolean;
  /** How long an idle canvas waits for company before its batch closes. */
  readonly windowMs: number;
  /** Most placements in one transaction. */
  readonly maxBatch: number;
  /** Most placements waiting per canvas, per process. More are refused (503). */
  readonly maxQueue: number;
  /** A placement that waited this long before its batch started is refused (503), never attempted. */
  readonly queueTimeoutMs: number;
}

export const DEFAULT_PLACEMENT_BATCH: PlacementBatchConfig = { enabled: false, windowMs: 2, maxBatch: 64, maxQueue: 512, queueTimeoutMs: 2000 };

function whole(env: Readonly<Record<string, string | undefined>>, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max} (got "${raw}").`);
  return n;
}

export function placementBatchConfig(env: Readonly<Record<string, string | undefined>>): PlacementBatchConfig {
  const flag = env['QUAD_PLACE_BATCH']?.trim();
  if (flag !== undefined && flag !== '' && flag !== 'on' && flag !== 'off') throw new Error(`QUAD_PLACE_BATCH must be "on" or "off" (got "${flag}").`);
  const d = DEFAULT_PLACEMENT_BATCH;
  const maxBatch = whole(env, 'QUAD_PLACE_BATCH_MAX', d.maxBatch, 1, 256);
  const maxQueue = whole(env, 'QUAD_PLACE_QUEUE_MAX', d.maxQueue, 1, 10_000);
  if (maxQueue < maxBatch) throw new Error(`QUAD_PLACE_QUEUE_MAX (${maxQueue}) must be at least QUAD_PLACE_BATCH_MAX (${maxBatch}).`);
  return {
    enabled: flag === undefined || flag === '' ? d.enabled : flag === 'on',
    windowMs: whole(env, 'QUAD_PLACE_BATCH_WINDOW_MS', d.windowMs, 0, 50),
    maxBatch,
    maxQueue,
    queueTimeoutMs: whole(env, 'QUAD_PLACE_QUEUE_TIMEOUT_MS', d.queueTimeoutMs, 100, 10_000),
  };
}
