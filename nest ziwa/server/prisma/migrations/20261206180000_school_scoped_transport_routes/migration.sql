-- New transport routes belong to one school. Existing routes stay unassigned
-- because legacy route records may be referenced by vehicles from several schools.
ALTER TABLE "TransportRoute" ADD COLUMN "schoolId" TEXT;
CREATE INDEX "TransportRoute_schoolId_isActive_name_idx" ON "TransportRoute"("schoolId", "isActive", "name");
ALTER TABLE "TransportRoute" ADD CONSTRAINT "TransportRoute_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
