ALTER TABLE "User" ADD COLUMN "schoolId" TEXT;
ALTER TABLE "ModuleRecord" ADD COLUMN "schoolId" TEXT;
ALTER TABLE "ImportBatch" ADD COLUMN "schoolId" TEXT;

INSERT INTO "School" ("id","code","name","isActive","createdAt","updatedAt")
SELECT 'nz-default-school','NEST-ZIWA','Nest Ziwa Schools',true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "School" WHERE "code"='NEST-ZIWA');

UPDATE "User"
SET "schoolId"=(SELECT "id" FROM "School" WHERE "code"='NEST-ZIWA' LIMIT 1)
WHERE "schoolId" IS NULL
  AND "role" <> 'DIRECTOR';

UPDATE "ModuleRecord"
SET "schoolId"=(SELECT "id" FROM "School" WHERE "code"='NEST-ZIWA' LIMIT 1)
WHERE "schoolId" IS NULL;

UPDATE "ImportBatch"
SET "schoolId"=(SELECT "id" FROM "School" WHERE "code"='NEST-ZIWA' LIMIT 1)
WHERE "schoolId" IS NULL;

CREATE INDEX "User_schoolId_idx" ON "User"("schoolId");
CREATE INDEX "ModuleRecord_schoolId_module_idx" ON "ModuleRecord"("schoolId","module");
CREATE INDEX "ImportBatch_schoolId_academicYear_term_idx" ON "ImportBatch"("schoolId","academicYear","term");

ALTER TABLE "User" ADD CONSTRAINT "User_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModuleRecord" ADD CONSTRAINT "ModuleRecord_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
