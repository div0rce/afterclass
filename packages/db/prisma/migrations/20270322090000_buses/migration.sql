-- Additive: the Rides tab's buses (docs/BUSES.md). What the roads have taught it, how good its guesses were, each
-- student's own class schedule, who is on the friends map for the next while, and arrival links. Nowhere here is a
-- point on a map: the friends map holds a place's id or only the part of campus, and a shared ride is never stored.
CREATE TABLE "bus_paces" (
    "tenant_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "mean" DOUBLE PRECISION NOT NULL,
    "dev" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "bus_paces_pkey" PRIMARY KEY ("tenant_id", "key")
);

CREATE TABLE "bus_scores" (
    "tenant_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "ahead" INTEGER NOT NULL,
    "n" INTEGER NOT NULL DEFAULT 0,
    "close" INTEGER NOT NULL DEFAULT 0,
    "off_secs" INTEGER NOT NULL DEFAULT 0,
    "late_secs" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bus_scores_pkey" PRIMARY KEY ("tenant_id", "day", "ahead")
);

CREATE TABLE "class_schedules" (
    "user_id" TEXT NOT NULL,
    "classes" JSONB NOT NULL,
    "until" TEXT NOT NULL,

    CONSTRAINT "class_schedules_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "map_spots" (
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "only" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "spot" TEXT,
    "zone" TEXT,
    "at" TIMESTAMP(3),

    CONSTRAINT "map_spots_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "eta_links" (
    "code" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "trip" JSONB NOT NULL,
    "arrive_at" TIMESTAMP(3) NOT NULL,
    "ended" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "eta_links_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "class_schedules_until_idx" ON "class_schedules"("until");
CREATE INDEX "map_spots_tenant_id_until_idx" ON "map_spots"("tenant_id", "until");
CREATE UNIQUE INDEX "eta_links_user_id_key" ON "eta_links"("user_id");
CREATE INDEX "eta_links_arrive_at_idx" ON "eta_links"("arrive_at");

ALTER TABLE "bus_paces" ADD CONSTRAINT "bus_paces_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bus_scores" ADD CONSTRAINT "bus_scores_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "map_spots" ADD CONSTRAINT "map_spots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "map_spots" ADD CONSTRAINT "map_spots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "eta_links" ADD CONSTRAINT "eta_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "eta_links" ADD CONSTRAINT "eta_links_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
