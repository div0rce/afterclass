-- Additive: Sentinel, the staff triage helper (ADR-0029, docs/SENTINEL.md). Three new tables and one new column
-- with a default; nothing existing changes meaning.

-- Immutable, content-hashed versions of the moderation and decision policies. A version is written the
-- first time a server runs with it and never changes or goes away.
CREATE TABLE "policy_versions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_versions_hash_check" CHECK ("hash" ~ '^[0-9a-f]{64}$'),
    -- The id says what it is: the policy's name and the start of its hash.
    CONSTRAINT "policy_versions_id_check" CHECK ("id" = "name" || '@' || left("hash", 12))
);

CREATE UNIQUE INDEX "policy_versions_name_hash_key" ON "policy_versions"("name", "hash");

CREATE TRIGGER "policy_versions_reject_update_delete"
BEFORE UPDATE OR DELETE ON "policy_versions"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

CREATE TRIGGER "policy_versions_reject_truncate"
BEFORE TRUNCATE ON "policy_versions"
FOR EACH STATEMENT EXECUTE FUNCTION "quad_reject_append_only_mutation"();

-- Decisions delivered before this migration named their rule only in "policy". They get one legacy
-- version, whose content and hash are pinned in apps/api/src/platform/policies.ts (LEGACY_DECISIONS) and
-- checked by its test. It is also the column's default, so an app rolled back to before M18 keeps storing
-- decisions, each under the legacy version, which is the policy that app runs.
INSERT INTO "policy_versions" ("id", "name", "hash", "content", "effective_from")
SELECT 'next-baseline@3bda3a1f2cfd', 'next-baseline', '3bda3a1f2cfd5b3a9a8a3b401f7eab8d4f2b3b4152d1d866d43ee6895cb24b0e',
       '{"legacy":true,"policies":["baseline-1","baseline-1+rotation","baseline-1+o01-bandit","baseline-1+o01-rotation"],"source":"packages/core/src/platform/decisions.ts and offers.ts at 772c8d5 (ADR-0021, ADR-0023)"}'::jsonb,
       COALESCE((SELECT min("created_at") FROM "decisions"), CURRENT_TIMESTAMP);

ALTER TABLE "decisions" ADD COLUMN "policy_versions" TEXT[] NOT NULL DEFAULT ARRAY['next-baseline@3bda3a1f2cfd']::TEXT[];

-- A decision is stored only with at least one version, every one of them stored. Versions are never
-- deleted, so a stored decision always resolves.
CREATE OR REPLACE FUNCTION "decisions_require_policy_versions"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF cardinality(NEW."policy_versions") = 0
     OR EXISTS (SELECT 1 FROM unnest(NEW."policy_versions") AS v(id) WHERE NOT EXISTS (SELECT 1 FROM "policy_versions" p WHERE p."id" = v.id)) THEN
    RAISE EXCEPTION 'a decision needs at least one stored policy version';
  END IF;
  -- The legacy version (the column's default) covers only the policies it names: a decision by any other
  -- policy that arrives without versions is refused, not filed under the legacy one.
  IF 'next-baseline@3bda3a1f2cfd' = ANY(NEW."policy_versions")
     AND NEW."policy" NOT IN ('baseline-1', 'baseline-1+rotation', 'baseline-1+o01-bandit', 'baseline-1+o01-rotation') THEN
    RAISE EXCEPTION 'a decision by policy % needs its own stored policy version, not the legacy one', NEW."policy";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "decisions_require_policy_versions"
BEFORE INSERT OR UPDATE OF "policy_versions" ON "decisions"
FOR EACH ROW EXECUTE FUNCTION "decisions_require_policy_versions"();

-- Moderation suggestions: an automatic pre-screen flag or refusal, or Sentinel's triage of a report, with
-- the version that produced it and pointers to its evidence (ids, never player text).
CREATE TABLE "moderation_suggestions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "subject_type" TEXT,
    "subject_id" TEXT,
    "report_id" TEXT,
    "policy_version" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "shown" BOOLEAN,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "moderation_suggestions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "moderation_suggestions_verdict_check" CHECK (
      ("source" = 'ucompute' AND "verdict" IN ('flag', 'refuse') AND "shown" IS NULL)
      OR ("source" = 'sentinel' AND "verdict" IN ('flag', 'clear') AND "shown" IS NOT NULL AND "report_id" IS NOT NULL)
    ),
    CONSTRAINT "moderation_suggestions_subject_check" CHECK (("subject_type" IS NULL) = ("subject_id" IS NULL)),
    CONSTRAINT "moderation_suggestions_evidence_check" CHECK (jsonb_typeof("evidence") = 'object')
);

CREATE INDEX "moderation_suggestions_tenant_id_report_id_created_at_idx" ON "moderation_suggestions"("tenant_id", "report_id", "created_at");
CREATE INDEX "moderation_suggestions_tenant_id_subject_type_subject_id_cr_idx" ON "moderation_suggestions"("tenant_id", "subject_type", "subject_id", "created_at");

ALTER TABLE "moderation_suggestions" ADD CONSTRAINT "moderation_suggestions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "moderation_suggestions" ADD CONSTRAINT "moderation_suggestions_policy_version_fkey" FOREIGN KEY ("policy_version") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "moderation_suggestions_reject_update_delete"
BEFORE UPDATE OR DELETE ON "moderation_suggestions"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

CREATE TRIGGER "moderation_suggestions_reject_truncate"
BEFORE TRUNCATE ON "moderation_suggestions"
FOR EACH STATEMENT EXECUTE FUNCTION "quad_reject_append_only_mutation"();

-- Reports staff decided with no Sentinel suggestion (before M18, or by an app rolled back past it) show
-- this version on the staff desk. Content and hash are pinned in apps/api/src/platform/policies.ts
-- (LEGACY_REPORTS) and checked by its test.
INSERT INTO "policy_versions" ("id", "name", "hash", "content", "effective_from")
SELECT 'sentinel@2d5c2b1cdd46', 'sentinel', '2d5c2b1cdd4607d0c3c129bd2b6f01f338774bbb6794ff0626354bed7095fdd5',
       '{"legacy":true,"source":"Decided on the staff desk by staff alone, without a Sentinel suggestion (before ADR-0029)","suggestion":null}'::jsonb,
       COALESCE((SELECT min("created_at") FROM "content_reports"), CURRENT_TIMESTAMP);

-- Which staff member saw which open report on the desk, first time only. S-01's second look is never
-- given by an admin who saw the report while it was open, in either arm, so the adjudicated label is
-- blind to Sentinel's verdict and to the first look.
CREATE TABLE "report_views" (
    "report_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_views_pkey" PRIMARY KEY ("report_id", "user_id")
);

ALTER TABLE "report_views" ADD CONSTRAINT "report_views_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
