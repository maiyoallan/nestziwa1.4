CREATE TABLE "InKindRequirement" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "item" "InKindItem" NOT NULL,
  "className" TEXT NOT NULL DEFAULT '*',
  "quantity" DECIMAL(14,3) NOT NULL,
  "unit" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "unitValue" DECIMAL(14,2),
  "dueAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InKindRequirement_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "InKindPledge" ADD COLUMN "requirementId" TEXT;
CREATE UNIQUE INDEX "InKindRequirement_schoolId_className_item_unit_period_key"
  ON "InKindRequirement"("schoolId", "className", "item", "unit", "period");
CREATE INDEX "InKindRequirement_schoolId_status_period_idx"
  ON "InKindRequirement"("schoolId", "status", "period");
CREATE UNIQUE INDEX "InKindPledge_requirementId_studentRecordId_key"
  ON "InKindPledge"("requirementId", "studentRecordId");
CREATE INDEX "InKindPledge_requirementId_idx" ON "InKindPledge"("requirementId");
ALTER TABLE "InKindRequirement" ADD CONSTRAINT "InKindRequirement_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InKindRequirement" ADD CONSTRAINT "InKindRequirement_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InKindPledge" ADD CONSTRAINT "InKindPledge_requirementId_fkey"
  FOREIGN KEY ("requirementId") REFERENCES "InKindRequirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
