// M12's Quiver gate, as the owner worded it (docs/PERFORMANCE.md §21d, ADR-0022 §5): Quiver's feature
// computation is at least 2x faster at p95 than the Postgres baseline, with identical outputs. It judges
// the computation alone: loading a resident copy is a cost of adopting Quiver, reported beside the gate,
// not charged to every question.
export const GATE_SPEEDUP = 2;

/** { speedup, met } from the two p95s (ms) and whether every output matched. */
export function quiverGate({ postgresP95, quiverP95, identical }) {
  const speedup = postgresP95 / quiverP95;
  return { speedup, met: identical === true && speedup >= GATE_SPEEDUP };
}
