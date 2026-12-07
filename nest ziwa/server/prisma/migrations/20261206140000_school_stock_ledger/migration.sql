CREATE TABLE "StockItem" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "itemCode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'pieces',
  "reorderLevel" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "currentQuantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "archivedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StockMovement" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "movementType" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "referenceCode" TEXT NOT NULL,
  "note" TEXT,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StockItem_schoolId_itemCode_key" ON "StockItem"("schoolId", "itemCode");
CREATE INDEX "StockItem_schoolId_archivedAt_name_idx" ON "StockItem"("schoolId", "archivedAt", "name");
CREATE UNIQUE INDEX "StockMovement_schoolId_referenceCode_key" ON "StockMovement"("schoolId", "referenceCode");
CREATE INDEX "StockMovement_schoolId_itemId_createdAt_idx" ON "StockMovement"("schoolId", "itemId", "createdAt");

ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StockItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
