CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "selectedSheetName" TEXT NOT NULL,
    "sheets" JSONB NOT NULL,
    "originalFile" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "headers" JSONB NOT NULL,
    "originalValues" JSONB NOT NULL,
    "values" JSONB NOT NULL,
    "matchStatus" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "matchCandidates" JSONB NOT NULL,
    "matchedStudentId" TEXT,
    "mergedRecordId" TEXT,
    "mergedAt" TIMESTAMP(3),
    "mergedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImportForward" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportForward_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ImportRow_batchId_sheetName_rowIndex_key" ON "ImportRow"("batchId", "sheetName", "rowIndex");
CREATE INDEX "ImportBatch_academicYear_term_kind_idx" ON "ImportBatch"("academicYear", "term", "kind");
CREATE INDEX "ImportBatch_createdAt_idx" ON "ImportBatch"("createdAt");
CREATE INDEX "ImportRow_batchId_sheetName_matchStatus_idx" ON "ImportRow"("batchId", "sheetName", "matchStatus");
CREATE INDEX "ImportRow_matchedStudentId_idx" ON "ImportRow"("matchedStudentId");
CREATE INDEX "ImportForward_recipientId_sentAt_idx" ON "ImportForward"("recipientId", "sentAt");
CREATE INDEX "ImportForward_batchId_sentAt_idx" ON "ImportForward"("batchId", "sentAt");

ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_batchId_fkey"
    FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_matchedStudentId_fkey"
    FOREIGN KEY ("matchedStudentId") REFERENCES "ModuleRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_mergedRecordId_fkey"
    FOREIGN KEY ("mergedRecordId") REFERENCES "ModuleRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ImportForward" ADD CONSTRAINT "ImportForward_batchId_fkey"
    FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportForward" ADD CONSTRAINT "ImportForward_senderId_fkey"
    FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportForward" ADD CONSTRAINT "ImportForward_recipientId_fkey"
    FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
