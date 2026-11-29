ALTER TABLE "User"
  ADD COLUMN "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecret" TEXT,
  ADD COLUMN "mfaRecoveryCodes" JSONB,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "emergencyContact" TEXT,
  ADD COLUMN "profilePhotoUrl" TEXT;

ALTER TABLE "ModuleRecord"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedById" TEXT,
  ADD COLUMN "deleteReason" TEXT;

CREATE TABLE "AuthSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "accessJti" TEXT NOT NULL,
  "refreshHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "replacedById" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuthSession_accessJti_key" ON "AuthSession"("accessJti");
CREATE UNIQUE INDEX "AuthSession_refreshHash_key" ON "AuthSession"("refreshHash");
CREATE INDEX "AuthSession_userId_expiresAt_revokedAt_idx" ON "AuthSession"("userId", "expiresAt", "revokedAt");
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LoginAttempt" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "email" TEXT NOT NULL,
  "success" BOOLEAN NOT NULL,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LoginAttempt_email_createdAt_idx" ON "LoginAttempt"("email", "createdAt");
CREATE INDEX "LoginAttempt_ipAddress_createdAt_idx" ON "LoginAttempt"("ipAddress", "createdAt");
ALTER TABLE "LoginAttempt" ADD CONSTRAINT "LoginAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PasswordResetToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_expiresAt_usedAt_idx" ON "PasswordResetToken"("userId", "expiresAt", "usedAt");
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RolePermissionGrant" (
  "id" TEXT NOT NULL,
  "role" "UserRole" NOT NULL,
  "module" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL DEFAULT true,
  "grantorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RolePermissionGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RolePermissionGrant_role_module_permission_key" ON "RolePermissionGrant"("role", "module", "permission");
CREATE INDEX "RolePermissionGrant_role_module_idx" ON "RolePermissionGrant"("role", "module");
ALTER TABLE "RolePermissionGrant" ADD CONSTRAINT "RolePermissionGrant_grantorId_fkey" FOREIGN KEY ("grantorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RecordHistory" (
  "id" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "userId" TEXT,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecordHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecordHistory_recordId_createdAt_idx" ON "RecordHistory"("recordId", "createdAt");
CREATE INDEX "RecordHistory_action_createdAt_idx" ON "RecordHistory"("action", "createdAt");
ALTER TABLE "RecordHistory" ADD CONSTRAINT "RecordHistory_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "ModuleRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecordHistory" ADD CONSTRAINT "RecordHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RecordDraft" (
  "id" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "recordId" TEXT,
  "ownerId" TEXT NOT NULL,
  "title" TEXT,
  "data" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RecordDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecordDraft_ownerId_module_recordId_key" ON "RecordDraft"("ownerId", "module", "recordId");
CREATE INDEX "RecordDraft_ownerId_module_updatedAt_idx" ON "RecordDraft"("ownerId", "module", "updatedAt");
ALTER TABLE "RecordDraft" ADD CONSTRAINT "RecordDraft_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "ModuleRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecordDraft" ADD CONSTRAINT "RecordDraft_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
