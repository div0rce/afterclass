// @quad/db — vectors from the local UCompute sidecar (docs/UCOMPUTE.md §4). Each is stored under the
// model that made it; similarity is computed in the API, not in SQL (no pgvector on the host).
import type { Db } from './shared.js';

export interface EmbeddingRow {
  readonly subjectId: string;
  readonly vector: number[];
}

export function embeddings(db: Db) {
  /** Store vectors for one kind of thing, replacing any earlier vector from the same model. */
  async function save(subjectType: string, model: string, rows: readonly EmbeddingRow[]): Promise<void> {
    await db.$transaction(
      rows.map((r) =>
        db.embedding.upsert({
          where: { subjectType_subjectId_model: { subjectType, subjectId: r.subjectId, model } },
          create: { subjectType, subjectId: r.subjectId, model, vector: r.vector },
          update: { vector: r.vector },
        }),
      ),
    );
  }

  /** Every vector of one kind made by one model. */
  async function list(subjectType: string, model: string): Promise<EmbeddingRow[]> {
    return db.embedding.findMany({ where: { subjectType, model }, select: { subjectId: true, vector: true }, orderBy: { subjectId: 'asc' } });
  }

  return { save, list };
}
