CREATE TABLE "SchoolAttendance" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "studentRecordId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "className" TEXT NOT NULL,
  "section" TEXT,
  "status" TEXT NOT NULL,
  "remarks" TEXT,
  "recordedById" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "archivedById" TEXT,
  "archiveReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SchoolAttendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SchoolAttendance_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SchoolAttendance_studentRecordId_fkey" FOREIGN KEY ("studentRecordId") REFERENCES "ModuleRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SchoolAttendance_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SchoolAttendance_studentRecordId_date_key" ON "SchoolAttendance"("studentRecordId", "date");
CREATE INDEX "SchoolAttendance_schoolId_className_date_idx" ON "SchoolAttendance"("schoolId", "className", "date");
CREATE INDEX "SchoolAttendance_studentRecordId_date_idx" ON "SchoolAttendance"("studentRecordId", "date");
