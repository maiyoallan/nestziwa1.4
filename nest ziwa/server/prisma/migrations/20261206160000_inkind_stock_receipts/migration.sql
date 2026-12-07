ALTER TABLE "StockMovement" ADD COLUMN "sourceInKindMovementId" TEXT;
CREATE UNIQUE INDEX "StockMovement_sourceInKindMovementId_key" ON "StockMovement"("sourceInKindMovementId");
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_sourceInKindMovementId_fkey" FOREIGN KEY ("sourceInKindMovementId") REFERENCES "InKindMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
