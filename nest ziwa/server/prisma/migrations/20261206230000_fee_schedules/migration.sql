CREATE TABLE "FeeSchedule" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "className" TEXT NOT NULL DEFAULT '*',
  "feeType" TEXT NOT NULL DEFAULT 'TUITION',
  "term" TEXT NOT NULL,
  "academicYear" INTEGER NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "dueAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "appliedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeeSchedule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeeSchedule_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FeeSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FeeSchedule_schoolId_id_key" ON "FeeSchedule"("schoolId", "id");
CREATE INDEX "FeeSchedule_schoolId_status_academicYear_term_idx" ON "FeeSchedule"("schoolId", "status", "academicYear", "term");

CREATE TABLE "FeeScheduleCharge" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "feeScheduleId" TEXT NOT NULL,
  "studentRecordId" TEXT NOT NULL,
  "moduleRecordId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeeScheduleCharge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeeScheduleCharge_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FeeScheduleCharge_schoolId_feeScheduleId_fkey" FOREIGN KEY ("schoolId", "feeScheduleId") REFERENCES "FeeSchedule"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FeeScheduleCharge_schoolId_studentRecordId_fkey" FOREIGN KEY ("schoolId", "studentRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FeeScheduleCharge_schoolId_moduleRecordId_fkey" FOREIGN KEY ("schoolId", "moduleRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FeeScheduleCharge_moduleRecordId_key" ON "FeeScheduleCharge"("moduleRecordId");
CREATE UNIQUE INDEX "FeeScheduleCharge_feeScheduleId_studentRecordId_key" ON "FeeScheduleCharge"("feeScheduleId", "studentRecordId");
CREATE INDEX "FeeScheduleCharge_schoolId_studentRecordId_idx" ON "FeeScheduleCharge"("schoolId", "studentRecordId");
