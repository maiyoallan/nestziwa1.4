CREATE TABLE "StudentDocumentFile" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "relatedRecordId" TEXT NOT NULL,
  "documentGroupId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "category" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "reviewNote" TEXT,
  "uploadedById" TEXT NOT NULL,
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "StudentDocumentFile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentDocumentFile_schoolId_documentGroupId_version_key"
  ON "StudentDocumentFile"("schoolId", "documentGroupId", "version");
CREATE INDEX "StudentDocumentFile_schoolId_relatedRecordId_category_createdAt_idx"
  ON "StudentDocumentFile"("schoolId", "relatedRecordId", "category", "createdAt");
CREATE INDEX "StudentDocumentFile_schoolId_documentGroupId_version_idx"
  ON "StudentDocumentFile"("schoolId", "documentGroupId", "version");
CREATE INDEX "StudentDocumentFile_schoolId_status_createdAt_idx"
  ON "StudentDocumentFile"("schoolId", "status", "createdAt");
CREATE UNIQUE INDEX "ModuleRecord_schoolId_id_key" ON "ModuleRecord"("schoolId", "id");

ALTER TABLE "StudentDocumentFile" ADD CONSTRAINT "StudentDocumentFile_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudentDocumentFile" ADD CONSTRAINT "StudentDocumentFile_schoolId_relatedRecordId_fkey"
  FOREIGN KEY ("schoolId", "relatedRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudentDocumentFile" ADD CONSTRAINT "StudentDocumentFile_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudentDocumentFile" ADD CONSTRAINT "StudentDocumentFile_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
