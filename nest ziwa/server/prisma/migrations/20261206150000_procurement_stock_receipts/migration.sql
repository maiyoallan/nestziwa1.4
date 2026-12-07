ALTER TABLE "StockMovement" ADD COLUMN "sourceRecordId" TEXT;
CREATE INDEX "StockMovement_schoolId_sourceRecordId_idx" ON "StockMovement"("schoolId", "sourceRecordId");
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_sourceRecordId_fkey" FOREIGN KEY ("sourceRecordId") REFERENCES "ModuleRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
