ALTER TABLE "AuditLog" ADD COLUMN "schoolId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "schoolId" TEXT;

UPDATE "AuditLog" AS log
SET "schoolId" = app_user."schoolId"
FROM "User" AS app_user
WHERE log."userId" = app_user."id"
  AND app_user."schoolId" IS NOT NULL;

CREATE INDEX "AuditLog_schoolId_createdAt_idx" ON "AuditLog"("schoolId", "createdAt");
CREATE INDEX "Notification_schoolId_targetRole_resolvedAt_createdAt_idx"
  ON "Notification"("schoolId", "targetRole", "resolvedAt", "createdAt");

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
