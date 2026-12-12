// apps/api — the placement path the integration suites run: one transaction per placement, or with
// QUAD_PLACE_BATCH=on group commit (docs/PERFORMANCE.md §21c). CI runs the placement suites both ways.
import { placementBatchConfig } from '@quad/config';
import { placementBatcher, type PlacementDeps } from '../services/placement.js';

export const PLACE_BATCH = placementBatchConfig(process.env);

/** These deps, batched when the run asks for it. */
export function batched(deps: PlacementDeps): PlacementDeps {
  return PLACE_BATCH.enabled ? { ...deps, batch: placementBatcher(deps, PLACE_BATCH) } : deps;
}
