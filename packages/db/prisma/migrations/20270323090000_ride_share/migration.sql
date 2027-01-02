-- Additive: ride share (docs/RIDES.md, docs/adr/0069-ride-share.md). Four new tables: a ride, who is in it or asked to
-- be, each time a driver said yes to what driving takes, and which reports about a player came from a ride.
-- CreateTable
CREATE TABLE "rides" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "host_user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "spot" TEXT NOT NULL,
    "leaves_at" TIMESTAMP(3) NOT NULL,
    "seats" INTEGER NOT NULL,
    "open_to" TEXT NOT NULL DEFAULT 'campus',
    "number" INTEGER NOT NULL,
    "car" JSONB,
    "status" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ride_seats" (
    "ride_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "late_min" INTEGER,
    "here_at" TIMESTAMP(3),
    "words" INTEGER,

    CONSTRAINT "ride_seats_pkey" PRIMARY KEY ("ride_id","user_id")
);

-- CreateTable
CREATE TABLE "ride_drivers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "words" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ride_drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ride_reports" (
    "ride_id" TEXT,
    "report_id" TEXT NOT NULL,
    "reporter_user_id" TEXT NOT NULL,
    "reported_user_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ride_reports_pkey" PRIMARY KEY ("report_id")
);

-- CreateIndex
CREATE INDEX "rides_tenant_id_status_leaves_at_idx" ON "rides"("tenant_id", "status", "leaves_at");

-- CreateIndex
CREATE INDEX "rides_host_user_id_leaves_at_idx" ON "rides"("host_user_id", "leaves_at");

-- CreateIndex
CREATE INDEX "rides_leaves_at_idx" ON "rides"("leaves_at");

-- CreateIndex
CREATE INDEX "ride_seats_user_id_status_idx" ON "ride_seats"("user_id", "status");

-- CreateIndex
CREATE INDEX "ride_drivers_user_id_at_idx" ON "ride_drivers"("user_id", "at");

-- CreateIndex
CREATE INDEX "ride_reports_reported_user_id_idx" ON "ride_reports"("reported_user_id");

-- CreateIndex
CREATE INDEX "ride_reports_reporter_user_id_idx" ON "ride_reports"("reporter_user_id");

-- CreateIndex
CREATE INDEX "ride_reports_ride_id_idx" ON "ride_reports"("ride_id");

-- AddForeignKey
ALTER TABLE "rides" ADD CONSTRAINT "rides_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rides" ADD CONSTRAINT "rides_host_user_id_fkey" FOREIGN KEY ("host_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_seats" ADD CONSTRAINT "ride_seats_ride_id_fkey" FOREIGN KEY ("ride_id") REFERENCES "rides"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_seats" ADD CONSTRAINT "ride_seats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_drivers" ADD CONSTRAINT "ride_drivers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_reports" ADD CONSTRAINT "ride_reports_ride_id_fkey" FOREIGN KEY ("ride_id") REFERENCES "rides"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_reports" ADD CONSTRAINT "ride_reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ride_reports" ADD CONSTRAINT "ride_reports_reported_user_id_fkey" FOREIGN KEY ("reported_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

