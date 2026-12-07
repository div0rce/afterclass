-- Additive: vectors from the local UCompute sidecar, for recommendations (docs/UCOMPUTE.md §4). One new
-- table; no existing table is touched. A plain REAL[] (pgvector is not installed on the host's Postgres),
-- compared by cosine similarity in code. Each row names the model that made it: vectors from two
-- models are never compared.
CREATE TABLE "embeddings" (
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vector" REAL[] NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "embeddings_pkey" PRIMARY KEY ("subject_type", "subject_id", "model"),
    CONSTRAINT "embeddings_vector_check" CHECK (cardinality("vector") > 0)
);
